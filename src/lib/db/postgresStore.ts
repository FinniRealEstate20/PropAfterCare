import postgres from 'postgres';
import type {
  DataStore,
  FormReport,
  MilestoneState,
  MilestoneStateMap,
  ReviewRequestRecord,
  SubmissionRecord
} from './types';
import type { MilestoneStatus } from '@/types';

/**
 * Postgres-/Supabase-Store. Läuft ausschließlich server-seitig mit der
 * Verbindung aus DATABASE_URL (Supabase: Connection-Pooler-String). Diese
 * Verbindung umgeht RLS – Zugriffsregeln setzt die API-Schicht durch; die
 * RLS-Policies schützen späteren direkten Client-Zugriff.
 *
 * Voraussetzung: supabase/migrations/* + supabase/seed.sql eingespielt
 * (scripts/db-setup.sh).
 */

type Sql = ReturnType<typeof postgres>;

const iso = (v: Date | string | null | undefined): string | undefined =>
  v == null ? undefined : new Date(v).toISOString();

function getSql(url: string): Sql {
  const g = globalThis as unknown as { __pacSql?: Sql };
  if (!g.__pacSql) {
    g.__pacSql = postgres(url, {
      max: 5,
      idle_timeout: 20,
      connect_timeout: 10,
      // Supabase-Pooler (Transaction-Mode) unterstützt keine Prepared Statements.
      prepare: false,
      onnotice: () => undefined
    });
  }
  return g.__pacSql;
}

interface ReportRow {
  public_id: string;
  form_id: string;
  broker_slug: string;
  reported_by: FormReport['reportedBy'];
  reporter_name: string;
  reason: FormReport['reason'];
  note: string;
  status: FormReport['status'];
  points: number;
  resolution_note: string | null;
  created_at: Date;
  resolved_at: Date | null;
}

function toReport(r: ReportRow): FormReport {
  return {
    id: r.public_id,
    formId: r.form_id,
    brokerId: r.broker_slug,
    reportedBy: r.reported_by,
    reporterName: r.reporter_name,
    reason: r.reason,
    note: r.note,
    status: r.status,
    points: r.points,
    resolutionNote: r.resolution_note ?? undefined,
    createdAt: iso(r.created_at)!,
    resolvedAt: iso(r.resolved_at)
  };
}

interface ReviewRow {
  public_id: string;
  buyer_slug: string;
  broker_slug: string;
  recipient: string;
  subject: string;
  delivery: ReviewRequestRecord['delivery'];
  source: ReviewRequestRecord['source'];
  provider_id: string | null;
  error: string | null;
  conditions_snapshot: ReviewRequestRecord['conditionsSnapshot'];
  created_at: Date;
}

function toReview(r: ReviewRow): ReviewRequestRecord {
  return {
    id: r.public_id,
    buyerId: r.buyer_slug,
    brokerId: r.broker_slug,
    to: r.recipient,
    subject: r.subject,
    delivery: r.delivery,
    source: r.source,
    providerId: r.provider_id ?? undefined,
    error: r.error ?? undefined,
    conditionsSnapshot: r.conditions_snapshot,
    createdAt: iso(r.created_at)!
  };
}

interface SubmissionRow {
  form_id: string;
  channel: SubmissionRecord['channel'];
  status: SubmissionRecord['status'];
  client_receipt_id: string;
  server_receipt_id: string;
  source: string | null;
  data: Record<string, string>;
  buyer_slug: string;
  buyer_email: string;
  submitted_at: Date;
  persisted_at: Date;
}

function toSubmission(r: SubmissionRow): SubmissionRecord {
  return {
    formId: r.form_id,
    channel: r.channel,
    status: r.status,
    clientReceiptId: r.client_receipt_id,
    serverReceiptId: r.server_receipt_id,
    source: r.source ?? undefined,
    data: r.data,
    buyer: { id: r.buyer_slug, email: r.buyer_email },
    submittedAt: iso(r.submitted_at)!,
    persistedAt: iso(r.persisted_at)!
  };
}

const REPORT_SELECT = (sql: Sql) => sql`
  select fr.public_id, fr.form_id, b.slug as broker_slug, fr.reported_by, fr.reporter_name,
         fr.reason, fr.note, fr.status, fr.points, fr.resolution_note, fr.created_at, fr.resolved_at
    from form_reports fr join brokers b on b.id = fr.broker_id`;

const REVIEW_SELECT = (sql: Sql) => sql`
  select rr.public_id, bu.slug as buyer_slug, br.slug as broker_slug, rr.recipient, rr.subject,
         rr.delivery, rr.source, rr.provider_id, rr.error, rr.conditions_snapshot, rr.created_at
    from review_requests rr
    join buyers bu on bu.id = rr.buyer_id
    join brokers br on br.id = rr.broker_id`;

export function createPostgresStore(url: string): DataStore {
  const sql = getSql(url);

  async function buyerUuid(slug: string): Promise<string> {
    const [row] = await sql<{ id: string }[]>`select id from buyers where slug = ${slug}`;
    if (!row) throw new Error(`Unbekannter Käufer: ${slug}`);
    return row.id;
  }

  return {
    kind: 'postgres',

    async getMilestoneStates(buyerId) {
      const rows = await sql<{ milestone_id: string; status: MilestoneStatus; done_at: Date | null; updated_at: Date }[]>`
        select m.milestone_id, m.status, m.done_at, m.updated_at
          from buyer_milestones m join buyers b on b.id = m.buyer_id
         where b.slug = ${buyerId}`;
      const out: MilestoneStateMap = {};
      for (const r of rows) {
        out[r.milestone_id] = { status: r.status, doneAt: iso(r.done_at) ?? null, updatedAt: iso(r.updated_at)! };
      }
      return out;
    },

    async getAllMilestoneStates() {
      const rows = await sql<{ slug: string; milestone_id: string; status: MilestoneStatus; done_at: Date | null; updated_at: Date }[]>`
        select b.slug, m.milestone_id, m.status, m.done_at, m.updated_at
          from buyer_milestones m join buyers b on b.id = m.buyer_id`;
      const out: Record<string, MilestoneStateMap> = {};
      for (const r of rows) {
        (out[r.slug] ??= {})[r.milestone_id] = {
          status: r.status,
          doneAt: iso(r.done_at) ?? null,
          updatedAt: iso(r.updated_at)!
        };
      }
      return out;
    },

    async setMilestoneStatus(buyerId, milestoneId, status) {
      const id = await buyerUuid(buyerId);
      const [row] = await sql<{ status: MilestoneStatus; done_at: Date | null; updated_at: Date }[]>`
        insert into buyer_milestones (buyer_id, milestone_id, status, done_at, updated_at)
        values (${id}, ${milestoneId}, ${status}, ${status === 'done' ? sql`now()` : null}, now())
        on conflict (buyer_id, milestone_id) do update set
          status = excluded.status,
          -- Bestehendes done_at behalten, wenn erneut "done" gemeldet wird.
          done_at = case when excluded.status = 'done'
                         then coalesce(buyer_milestones.done_at, now()) else null end,
          updated_at = now()
        returning status, done_at, updated_at`;
      const state: MilestoneState = {
        status: row.status,
        doneAt: iso(row.done_at) ?? null,
        updatedAt: iso(row.updated_at)!
      };
      return state;
    },

    async resetMilestones(buyerId) {
      if (buyerId) {
        await sql`delete from buyer_milestones where buyer_id = (select id from buyers where slug = ${buyerId})`;
      } else {
        await sql`delete from buyer_milestones`;
      }
    },

    async markChatUsed(buyerId) {
      await sql`update buyers set ai_chat_first_used_at = now()
                 where slug = ${buyerId} and ai_chat_first_used_at is null`;
    },

    async getChatUsage() {
      const rows = await sql<{ slug: string; at: Date }[]>`
        select slug, ai_chat_first_used_at as at from buyers
         where ai_chat_first_used_at is not null and slug is not null`;
      return Object.fromEntries(rows.map(r => [r.slug, iso(r.at)!]));
    },

    async upsertSubmission(input) {
      const id = await buyerUuid(input.buyer?.id ?? '');
      const [row] = await sql<SubmissionRow[]>`
        with up as (
          insert into submissions (buyer_id, form_id, channel, status, client_receipt_id,
                                   server_receipt_id, source, data, submitted_at)
          values (${id}, ${input.formId}, ${input.channel}, ${input.status}, ${input.clientReceiptId},
                  ${input.serverReceiptId}, ${input.source ?? null}, ${sql.json(input.data)},
                  ${input.submittedAt})
          on conflict (buyer_id, client_receipt_id) do update set
            status = excluded.status, data = excluded.data, persisted_at = now()
          returning *
        )
        select up.form_id, up.channel, up.status, up.client_receipt_id, up.server_receipt_id,
               up.source, up.data, b.slug as buyer_slug, b.email as buyer_email,
               up.submitted_at, up.persisted_at
          from up join buyers b on b.id = up.buyer_id`;
      return toSubmission(row);
    },

    async listSubmissions({ limit, buyerId }) {
      const rows = await sql<SubmissionRow[]>`
        select s.form_id, s.channel, s.status, s.client_receipt_id, s.server_receipt_id, s.source,
               s.data, b.slug as buyer_slug, b.email as buyer_email, s.submitted_at, s.persisted_at
          from submissions s join buyers b on b.id = s.buyer_id
         ${buyerId ? sql`where b.slug = ${buyerId}` : sql``}
         order by s.persisted_at desc
         limit ${limit}`;
      return rows.map(toSubmission);
    },

    async clearSubmissions() {
      await sql`delete from submissions`;
    },

    async findActiveReviewRequest(buyerId) {
      const [row] = await sql<ReviewRow[]>`
        ${REVIEW_SELECT(sql)} where bu.slug = ${buyerId} and rr.delivery <> 'failed' limit 1`;
      return row ? toReview(row) : undefined;
    },

    async insertReviewRequest(r) {
      await sql`
        insert into review_requests (public_id, buyer_id, broker_id, recipient, subject, delivery,
                                     source, provider_id, error, conditions_snapshot, created_at)
        values (${r.id},
                (select id from buyers where slug = ${r.buyerId}),
                (select id from brokers where slug = ${r.brokerId}),
                ${r.to}, ${r.subject}, ${r.delivery}, ${r.source}, ${r.providerId ?? null},
                ${r.error ?? null}, ${sql.json(r.conditionsSnapshot)}, ${r.createdAt})`;
      return r;
    },

    async listReviewRequests(brokerId) {
      const rows = await sql<ReviewRow[]>`
        ${REVIEW_SELECT(sql)} ${brokerId ? sql`where br.slug = ${brokerId}` : sql``}
        order by rr.created_at desc`;
      return rows.map(toReview);
    },

    async clearReviewRequests() {
      await sql`delete from review_requests`;
    },

    async createReport(input) {
      const [existing] = await sql<ReportRow[]>`
        ${REPORT_SELECT(sql)}
         where fr.form_id = ${input.formId} and b.slug = ${input.brokerId} and fr.status = 'under_review'
         limit 1`;
      if (existing) return { report: toReport(existing), duplicate: true };
      // Der Unique-Index form_reports_one_open fängt parallele Doppelmeldungen ab.
      const inserted = await sql<{ public_id: string }[]>`
        insert into form_reports (public_id, form_id, broker_id, reported_by, reporter_name, reason, note)
        values (${input.id}, ${input.formId}, (select id from brokers where slug = ${input.brokerId}),
                ${input.reportedBy}, ${input.reporterName}, ${input.reason}, ${input.note})
        on conflict do nothing
        returning public_id`;
      const [row] = await sql<ReportRow[]>`
        ${REPORT_SELECT(sql)}
         where ${inserted.length ? sql`fr.public_id = ${input.id}` : sql`fr.form_id = ${input.formId} and b.slug = ${input.brokerId} and fr.status = 'under_review'`}
         limit 1`;
      return { report: toReport(row), duplicate: inserted.length === 0 };
    },

    async resolveReport(id, decision, points, note) {
      await sql`
        update form_reports
           set status = ${decision}, points = ${points}, resolution_note = ${note ?? null}, resolved_at = now()
         where public_id = ${id} and status = 'under_review'`;
      const [row] = await sql<ReportRow[]>`${REPORT_SELECT(sql)} where fr.public_id = ${id}`;
      return row ? toReport(row) : undefined;
    },

    async listReports(filter) {
      const conds = [
        filter?.formId ? sql`fr.form_id = ${filter.formId}` : null,
        filter?.brokerId ? sql`b.slug = ${filter.brokerId}` : null,
        filter?.status ? sql`fr.status = ${filter.status}` : null
      ].filter((c): c is NonNullable<typeof c> => c !== null);
      const where = conds.length
        ? sql`where ${conds.reduce((acc, c, i) => (i === 0 ? c : sql`${acc} and ${c}`))}`
        : sql``;
      const rows = await sql<ReportRow[]>`${REPORT_SELECT(sql)} ${where} order by fr.created_at desc`;
      return rows.map(toReport);
    },

    async clearReports() {
      await sql`delete from form_reports`;
    }
  };
}
