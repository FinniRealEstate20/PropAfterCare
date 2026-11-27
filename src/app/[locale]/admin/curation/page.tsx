import Link from 'next/link';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { formCatalog } from '@/lib/documents';
import { BACKOFFICE_COOKIE, verifySessionToken } from '@/lib/auth/backoffice';
import { Logo } from '@/components/Logo';
import { BackofficeLogout, CurationBackoffice } from '@/components/CurationBackoffice';

export const dynamic = 'force-dynamic';

export default async function CurationBackofficePage({
  params
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  // Schutz in der Tiefe: nicht allein auf die Middleware verlassen
  // (vgl. CVE-2025-29927, Middleware-Bypass in Next.js < 14.2.25).
  const session = (await cookies()).get(BACKOFFICE_COOKIE)?.value;
  if (!(await verifySessionToken(session))) {
    redirect(`/${locale}/admin/login?next=${encodeURIComponent(`/${locale}/admin/curation`)}`);
  }
  const td = await getTranslations('documents');
  const formNames = Object.fromEntries(
    formCatalog.map(f => [f.id, td(`items.${f.id}.name`)])
  );

  return (
    <main className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="container-page flex items-center justify-between py-4">
          <Link href={`/${locale}`} className="flex items-center gap-3" aria-label="PropAfterCare Startseite">
            <Logo variant="full" priority className="h-9" />
            <span className="hidden border-l border-slate-200 pl-3 text-xs font-medium text-ink-muted sm:block">
              Backoffice
            </span>
          </Link>
          <div className="flex items-center gap-5">
            <Link href={`/${locale}/broker/curators`} className="text-sm font-medium text-ink-soft hover:text-ink">
              Zum Makler-Cockpit →
            </Link>
            <BackofficeLogout />
          </div>
        </div>
      </header>
      <div className="container-page py-10">
        <h1 className="text-3xl font-bold text-ink">Mitkuration prüfen</h1>
        <p className="mt-1 max-w-2xl text-ink-soft">
          Gemeldete Formulare binnen 48 Stunden prüfen. Bestätigen vergibt 1 Punkt an den Makler,
          Zurückweisen setzt das Formular ohne Strafe wieder auf „aktiv“.
        </p>
        <CurationBackoffice formNames={formNames} />
      </div>
    </main>
  );
}
