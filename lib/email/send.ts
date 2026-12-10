import { anyDemoEmail, DEMO_BLOCKED_MESSAGE, isDemoRequest } from '@/lib/demo/guard'
/**
 * Wysyłka e-maili przez Resend (https://resend.com) — bez dodatkowych bibliotek, zwykłym fetch.
 * Wymaga zmiennych środowiskowych:
 *   RESEND_API_KEY  – klucz API Resend
 *   EMAIL_FROM      – nadawca, np. "SuperKsięgowa <faktury@mojasuperksiegowa.pl>" (domena zweryfikowana w Resend)
 */

export interface EmailAttachment {
  filename: string
  /** Treść pliku w base64 */
  content: string
}

export interface EmailMessage {
  to: string[]
  cc?: string[]
  replyTo?: string | null
  subject: string
  html: string
  text?: string
  attachments?: EmailAttachment[]
  /** Nadawca inny niż EMAIL_FROM (np. adres firmy do faktur przy odpowiedzi nadawcy); domena musi być zweryfikowana w Resend */
  from?: string
  /** Dodatkowe nagłówki, np. In-Reply-To / References przy odpowiedzi */
  headers?: Record<string, string>
  /** Kod logowania/rejestracji na adres osoby: idzie także na adres konta demo (osoba zakłada prawdziwe konto) */
  authCode?: boolean
}

export function emailConfigured(): boolean {
  return !!process.env.RESEND_API_KEY && !!process.env.EMAIL_FROM
}

export const EMAIL_NOT_CONFIGURED =
  'Wysyłka e-maili nie jest jeszcze skonfigurowana (brak RESEND_API_KEY i EMAIL_FROM w ustawieniach Vercel).'

export async function sendEmail(msg: EmailMessage): Promise<{ id: string } | { error: string }> {
  // Demo: nic nie wychodzi (sesja demo albo adresat to konto demo), patrz lib/demo/guard.ts
  const recipients = [msg.to, msg.cc ?? []].flat().filter((v): v is string => typeof v === 'string')
  if (!msg.authCode && ((await isDemoRequest()) || (await anyDemoEmail(recipients)))) return { error: DEMO_BLOCKED_MESSAGE }
  if (!emailConfigured()) return { error: EMAIL_NOT_CONFIGURED }
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: msg.from || process.env.EMAIL_FROM,
        to: msg.to,
        cc: msg.cc?.length ? msg.cc : undefined,
        reply_to: msg.replyTo || undefined,
        subject: msg.subject,
        html: msg.html,
        text: msg.text,
        attachments: msg.attachments?.length ? msg.attachments : undefined,
        headers: msg.headers && Object.keys(msg.headers).length ? msg.headers : undefined,
      }),
    })
    const json = (await res.json().catch(() => ({}))) as { id?: string; message?: string; name?: string }
    if (!res.ok || !json.id) return { error: json.message || `Błąd wysyłki (${res.status})` }
    return { id: json.id }
  } catch (e) {
    return { error: (e as Error).message }
  }
}

const EMAIL_RE = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/

/** Rozbija listę adresów (przecinki, średniki, spacje) i zwraca poprawne oraz błędne. */
export function parseEmails(v: unknown): { ok: string[]; bad: string[] } {
  const parts = String(v ?? '')
    .split(/[\s,;]+/)
    .map(s => s.trim())
    .filter(Boolean)
  return { ok: parts.filter(p => EMAIL_RE.test(p)), bad: parts.filter(p => !EMAIL_RE.test(p)) }
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Prosty HTML z tekstu: akapity, linki klikalne, opcjonalny przycisk. */
export function textToHtml(text: string, button?: { label: string; url: string }): string {
  const body = esc(text)
    .split(/\n{2,}/)
    .map(p => `<p style="margin:0 0 14px">${p.replace(/\n/g, '<br>').replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>')}</p>`)
    .join('')
  const btn = button
    ? `<p style="margin:22px 0"><a href="${esc(button.url)}" style="background:#0f766e;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none;display:inline-block">${esc(button.label)}</a></p>`
    : ''
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#111;max-width:600px">${body}${btn}</div>`
}
