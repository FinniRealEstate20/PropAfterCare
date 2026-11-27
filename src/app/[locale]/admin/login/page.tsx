import Link from 'next/link';
import { setRequestLocale } from 'next-intl/server';
import { Logo } from '@/components/Logo';
import { BackofficeLoginForm } from '@/components/BackofficeLoginForm';
import { isBackofficeConfigured } from '@/lib/auth/backoffice';

export const dynamic = 'force-dynamic';

export default async function BackofficeLoginPage({
  params,
  searchParams
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ next?: string }>;
}) {
  const { locale } = await params;
  const { next } = await searchParams;
  setRequestLocale(locale);
  // Nur interne Ziele zulassen (kein Open Redirect).
  const target =
    next && next.startsWith(`/${locale}/admin`) && !next.startsWith('//')
      ? next
      : `/${locale}/admin/curation`;

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <div className="card w-full max-w-sm">
        <Link href={`/${locale}`} aria-label="PropAfterCare Startseite">
          <Logo variant="full" className="h-9" />
        </Link>
        <h1 className="mt-6 text-xl font-bold text-ink">Backoffice-Anmeldung</h1>
        {isBackofficeConfigured() ? (
          <BackofficeLoginForm target={target} />
        ) : (
          <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200">
            Das Backoffice ist gesperrt, weil kein Passwort konfiguriert ist. Setze
            <code className="mx-1 rounded bg-white px-1">BACKOFFICE_PASSWORD</code>
            (mindestens 8 Zeichen) und starte den Server neu.
          </p>
        )}
      </div>
    </main>
  );
}
