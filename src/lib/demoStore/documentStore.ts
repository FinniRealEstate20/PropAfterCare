import { promises as fs } from 'node:fs';
import path from 'node:path';
import type {
  DataStore,
  FormReport,
  MilestoneStateMap,
  ReviewRequestRecord,
  StoreKind,
  SubmissionRecord
} from './types';

/**
 * Datei- bzw. Speicher-Store. Ein einziges JSON-Dokument, das nach jeder
 * Änderung atomar (tmp + rename) geschrieben wird. Gedacht für Entwicklung,
 * Demo und einen kleinen selbst gehosteten Pilot – nicht für Serverless
 * (Vercel hat kein dauerhaftes Dateisystem → dort DATABASE_URL setzen).
 */

interface Doc {
  version: 1;
  milestones: Record<string, MilestoneStateMap>;
  chatUsage: Record<string, string>;
  submissions: SubmissionRecord[];
  reviewRequests: ReviewRequestRecord[];
  formReports: FormReport[];
}

const MAX_SUBMISSIONS = 2000;

function emptyDoc(): Doc {
  return { version: 1, milestones: {}, chatUsage: {}, submissions: [], reviewRequests: [], formReports: [] };
}

export function createDocumentStore(filePath: string | null): DataStore {
  const kind: StoreKind = filePath ? 'file' : 'memory';
  let doc: Doc | null = null;
  let loading: Promise<Doc> | null = null;
  // Serialisiert Schreibzugriffe, damit sich parallele Requests nicht überholen.
  let queue: Promise<unknown> = Promise.resolve();

  async function load(): Promise<Doc> {
    if (doc) return doc;
    if (!loading) {
      loading = (async () => {
        if (!filePath) return emptyDoc();
        try {
          const raw = await fs.readFile(filePath, 'utf8');
          return { ...emptyDoc(), ...(JSON.parse(raw) as Partial<Doc>) } as Doc;
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
            console.error(`[db:file] ${filePath} nicht lesbar, starte leer`, err);
          }
          return emptyDoc();
        }
      })();
    }
    doc = await loading;
    return doc;
  }

  async function persist() {
    if (!filePath || !doc) return;
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(doc, null, 2), 'utf8');
    await fs.rename(tmp, filePath);
  }

  function mutate<T>(fn: (d: Doc) => T): Promise<T> {
    const run = queue.then(async () => {
      const d = await load();
      const result = fn(d);
      await persist();
      return result;
    });
    queue = run.catch(() => undefined);
    return run;
  }

  const read = async <T>(fn: (d: Doc) => T): Promise<T> => fn(await load());
  const clone = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));

  return {
    kind,

    getMilestoneStates: buyerId => read(d => clone(d.milestones[buyerId] ?? {})),
    getAllMilestoneStates: () => read(d => clone(d.milestones)),
    setMilestoneStatus: (buyerId, milestoneId, status) =>
      mutate(d => {
        const now = new Date().toISOString();
        const prev = d.milestones[buyerId]?.[milestoneId];
        const state = {
          status,
          // Bestehendes doneAt behalten, wenn erneut "done" gemeldet wird.
          doneAt: status === 'done' ? (prev?.status === 'done' && prev.doneAt ? prev.doneAt : now) : null,
          updatedAt: now
        };
        d.milestones[buyerId] = { ...(d.milestones[buyerId] ?? {}), [milestoneId]: state };
        return clone(state);
      }),
    resetMilestones: buyerId =>
      mutate(d => {
        if (buyerId) delete d.milestones[buyerId];
        else d.milestones = {};
      }),

    markChatUsed: buyerId =>
      mutate(d => {
        if (!d.chatUsage[buyerId]) d.chatUsage[buyerId] = new Date().toISOString();
      }),
    getChatUsage: () => read(d => clone(d.chatUsage)),

    upsertSubmission: input =>
      mutate(d => {
        const now = new Date().toISOString();
        const idx = d.submissions.findIndex(
          r => r.clientReceiptId === input.clientReceiptId && r.buyer?.id === input.buyer?.id
        );
        if (idx >= 0) {
          const updated: SubmissionRecord = {
            ...d.submissions[idx],
            status: input.status,
            data: input.data,
            buyer: input.buyer ?? d.submissions[idx].buyer,
            persistedAt: now
          };
          d.submissions[idx] = updated;
          return clone(updated);
        }
        const record: SubmissionRecord = { ...input, persistedAt: now };
        d.submissions.unshift(record);
        if (d.submissions.length > MAX_SUBMISSIONS) d.submissions.length = MAX_SUBMISSIONS;
        return clone(record);
      }),
    listSubmissions: ({ limit, buyerId }) =>
      read(d =>
        clone((buyerId ? d.submissions.filter(r => r.buyer?.id === buyerId) : d.submissions).slice(0, limit))
      ),
    clearSubmissions: () =>
      mutate(d => {
        d.submissions = [];
      }),

    findActiveReviewRequest: buyerId =>
      read(d => clone(d.reviewRequests.find(r => r.buyerId === buyerId && r.delivery !== 'failed'))),
    insertReviewRequest: record =>
      mutate(d => {
        d.reviewRequests.unshift(record);
        return clone(record);
      }),
    listReviewRequests: brokerId =>
      read(d => clone(brokerId ? d.reviewRequests.filter(r => r.brokerId === brokerId) : d.reviewRequests)),
    clearReviewRequests: () =>
      mutate(d => {
        d.reviewRequests = [];
      }),

    createReport: input =>
      mutate(d => {
        const existing = d.formReports.find(
          r => r.formId === input.formId && r.brokerId === input.brokerId && r.status === 'under_review'
        );
        if (existing) return { report: clone(existing), duplicate: true };
        const report: FormReport = {
          ...input,
          status: 'under_review',
          points: 0,
          createdAt: new Date().toISOString()
        };
        d.formReports.unshift(report);
        return { report: clone(report), duplicate: false };
      }),
    resolveReport: (id, decision, points, note) =>
      mutate(d => {
        const report = d.formReports.find(r => r.id === id);
        if (!report || report.status !== 'under_review') return clone(report);
        report.status = decision;
        report.points = points;
        report.resolutionNote = note;
        report.resolvedAt = new Date().toISOString();
        return clone(report);
      }),
    listReports: filter =>
      read(d =>
        clone(
          d.formReports.filter(
            r =>
              (!filter?.formId || r.formId === filter.formId) &&
              (!filter?.brokerId || r.brokerId === filter.brokerId) &&
              (!filter?.status || r.status === filter.status)
          )
        )
      ),
    clearReports: () =>
      mutate(d => {
        d.formReports = [];
      })
  };
}
