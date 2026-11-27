import type { Broker } from '@/types';

export interface ReviewEmailInput {
  broker: Pick<Broker, 'name' | 'company' | 'email' | 'phone' | 'googleReviewUrl'>;
  buyer: { name: string; email: string; address?: string };
}

export interface ReviewEmail {
  to: string;
  replyTo: string;
  fromName: string;
  subject: string;
  text: string;
  html: string;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Persönliche Bewertungs-Mail im Namen des Maklers (White-Label).
 * Bewusst kurz: ein Satz Dank, ein Satz Bitte, ein Button.
 */
export function buildReviewEmail({ broker, buyer }: ReviewEmailInput): ReviewEmail {
  const firstName = buyer.name.split(' ')[0] || buyer.name;
  const brokerFirst = broker.name.split(' ')[0] || broker.name;
  const subject = `${firstName}, wie geht's im neuen Zuhause?`;

  const lines = [
    `Hallo ${firstName},`,
    '',
    `jetzt seid ihr ein paar Tage im neuen Zuhause${buyer.address ? ` in der ${buyer.address.split(',')[0]}` : ''} – ich hoffe, die Kisten sind größtenteils ausgepackt.`,
    '',
    'Es war mir wichtig, dass ihr auch nach dem Notartermin nicht allein mit Behörden, Versorgern und Fristen seid. Wenn euch das geholfen hat, würde ich mich sehr über eine kurze Google-Bewertung freuen. Das dauert eine Minute und hilft mir enorm:',
    '',
    broker.googleReviewUrl,
    '',
    'Und falls noch irgendetwas offen ist: Meldet euch jederzeit direkt bei mir.',
    '',
    'Herzliche Grüße',
    broker.name,
    broker.company,
    broker.phone
  ];
  const text = lines.join('\n');

  const html = `<!doctype html>
<html lang="de"><body style="margin:0;background:#f8fafc;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0f172a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;border:1px solid #e2e8f0;padding:28px">
<tr><td style="font-size:15px;line-height:1.6">
<p style="margin:0 0 14px">Hallo ${escapeHtml(firstName)},</p>
<p style="margin:0 0 14px">jetzt seid ihr ein paar Tage im neuen Zuhause – ich hoffe, die Kisten sind größtenteils ausgepackt.</p>
<p style="margin:0 0 20px">Es war mir wichtig, dass ihr auch nach dem Notartermin nicht allein mit Behörden, Versorgern und Fristen seid. Wenn euch das geholfen hat, würde ich mich sehr über eine kurze Google-Bewertung freuen.</p>
<p style="margin:0 0 24px" align="center"><a href="${escapeHtml(broker.googleReviewUrl)}" style="display:inline-block;background:#0469c4;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:999px">${escapeHtml(brokerFirst)} auf Google bewerten</a></p>
<p style="margin:0 0 14px">Und falls noch irgendetwas offen ist: Meldet euch jederzeit direkt bei mir.</p>
<p style="margin:0">Herzliche Grüße<br><strong>${escapeHtml(broker.name)}</strong><br>${escapeHtml(broker.company)}<br>${escapeHtml(broker.phone)}</p>
</td></tr></table>
<p style="font-size:11px;color:#94a3b8;margin:12px 0 0">Versendet über PropAfterCare im Auftrag von ${escapeHtml(broker.company)}.</p>
</td></tr></table></body></html>`;

  return {
    to: buyer.email,
    replyTo: broker.email,
    fromName: broker.name,
    subject,
    text,
    html
  };
}
