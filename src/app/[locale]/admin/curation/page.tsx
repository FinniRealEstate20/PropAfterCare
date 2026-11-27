import Link from 'next/link';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { formCatalog } from '@/lib/documents';
import { Logo } from '@/components/Logo';
import { CurationBackoffice } from '@/components/CurationBackoffice';

export const dynamic = 'force-dynamic';

export default async function CurationBackofficePage({
  params
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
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
          <Link href={`/${locale}/broker/curators`} className="text-sm font-medium text-ink-soft hover:text-ink">
            Zum Makler-Cockpit →
          </Link>
        </div>
      </header>
      <div className="container-page py-10">
        <h1 className="text-3xl font-bold text-ink">Mitkuration prüfen</h1>
        <p className="mt-1 max-w-2xl text-ink-soft">
          Gemeldete Formulare binnen 48 Stunden prüfen. Bestätigen vergibt 1 Punkt an den Makler,
          Zurückweisen setzt das Formular ohne Strafe wieder auf „aktiv“.
        </p>
        <p className="mt-3 inline-block rounded-lg bg-amber-50 px-3 py-1.5 text-xs text-amber-900 ring-1 ring-amber-200">
          MVP: Diese Seite ist noch nicht zugriffsgeschützt. Vor dem Live-Pilot hinter Auth legen.
        </p>
        <CurationBackoffice formNames={formNames} />
      </div>
    </main>
  );
}
