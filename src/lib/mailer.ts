/**
 * Minimaler Mailer. Versand über Resend (https://resend.com), sobald
 * RESEND_API_KEY und MAIL_FROM gesetzt sind. Ohne Konfiguration läuft alles im
 * Vorschau-Modus: Die Mail wird erzeugt und protokolliert, aber nicht verschickt.
 */

export interface OutgoingMail {
  to: string;
  replyTo?: string;
  fromName?: string;
  subject: string;
  text: string;
  html: string;
}

export type MailDelivery =
  | { mode: 'sent'; providerId: string }
  | { mode: 'preview' }
  | { mode: 'failed'; error: string };

export function isMailerConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY && process.env.MAIL_FROM);
}

export async function sendMail(mail: OutgoingMail): Promise<MailDelivery> {
  const apiKey = process.env.RESEND_API_KEY;
  const fromAddress = process.env.MAIL_FROM;
  if (!apiKey || !fromAddress) {
    console.log(`[mailer] preview → ${mail.to} · "${mail.subject}"`);
    return { mode: 'preview' };
  }

  const from = mail.fromName ? `${mail.fromName} <${fromAddress}>` : fromAddress;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from,
        to: [mail.to],
        reply_to: mail.replyTo,
        subject: mail.subject,
        text: mail.text,
        html: mail.html
      }),
      signal: controller.signal
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      return { mode: 'failed', error: `HTTP ${res.status} ${body.slice(0, 200)}` };
    }
    const json = (await res.json().catch(() => ({}))) as { id?: string };
    return { mode: 'sent', providerId: json.id ?? 'unknown' };
  } catch (err) {
    return { mode: 'failed', error: err instanceof Error ? err.message : 'unknown_error' };
  } finally {
    clearTimeout(timer);
  }
}
