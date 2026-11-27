import type { SessionInfo } from '@/lib/auth/getUser';
import { createSupabaseServiceClient } from '@/lib/supabase/service';

/** Anzeigename und Org-Name des eingeloggten Nutzers (für Meldungen, Bestenliste). */
export async function sessionDisplay(session: SessionInfo): Promise<{ name: string; orgName: string }> {
  const db = createSupabaseServiceClient();
  const table = session.role === 'broker' ? 'broker_profiles' : 'buyer_profiles';
  const [{ data: profile }, { data: org }] = await Promise.all([
    db.from(table).select('full_name').eq('user_id', session.userId).maybeSingle<{ full_name: string }>(),
    session.orgId
      ? db.from('orgs').select('name').eq('id', session.orgId).maybeSingle<{ name: string }>()
      : Promise.resolve({ data: null })
  ]);
  const name = profile?.full_name ?? session.email;
  return {
    name: session.role === 'buyer' ? `${name} (Käufer:in)` : name,
    orgName: org?.name ?? 'Dein Büro'
  };
}
