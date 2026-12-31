import { anyDemoEmail, DEMO_BLOCKED_MESSAGE, isDemoRequest } from '@/lib/demo/guard'
import { brandedFrom, MISK_SENDER_NAME } from '@/lib/email/brand-layout'
import { safeErrorText } from '@/lib/security/safe-error'
import { isRecoveryMode, RECOVERY_BLOCKED_MESSAGE } from '@/lib/kopie/tryb-odtworzenia'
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
  /**
   * Powiadomienie do zespołu MiSK (np. „gość demo prosi o telefon”): wychodzi także z sesji demo. Tylko na adresy
   * ustalone po stronie serwera (lib/demo/notify.ts), nigdy na adres wpisany przez osobę w demo.
   */
  teamNotice?: boolean
  /** Ten sam klucz w ciągu 24 h = Resend nie wyśle drugiego e-maila (bezpieczne ponowienie z crona) */
  idempotencyKey?: string
}

export function emailConfigured(): boolean {
  return !!process.env.RESEND_API_KEY && !!process.env.EMAIL_FROM
}

export const EMAIL_NOT_CONFIGURED =
  'Wysyłka e-maili nie jest jeszcze skonfigurowana (brak RESEND_API_KEY i EMAIL_FROM w ustawieniach Vercel).'

export async function sendEmail(msg: EmailMessage): Promise<{ id: string } | { error: string }> {
  // Demo: nic nie wychodzi (sesja demo albo adresat to konto demo), patrz lib/demo/guard.ts
  const recipients = [msg.to, msg.cc ?? []].flat().filter((v): v is string => typeof v === 'string')
  if (isRecoveryMode()) return { error: RECOVERY_BLOCKED_MESSAGE }
  if (!msg.authCode && ((!msg.teamNotice && (await isDemoRequest())) || (await anyDemoEmail(recipients))))
    return { error: DEMO_BLOCKED_MESSAGE }
  if (!emailConfigured()) return { error: EMAIL_NOT_CONFIGURED }
  try {
    // Limit 15 s i jedno ponowienie przy 429 (Resend: 2 żądania/s) – seria przypomnień z crona nie gubi maili,
    // a zawieszone połączenie nie zjada budżetu crona (G-30, przegląd architektury)
    const send = () =>
      fetch('https://api.resend.com/emails', {
        signal: AbortSignal.timeout(15_000),
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          'Content-Type': 'application/json',
          ...(msg.idempotencyKey ? { 'Idempotency-Key': msg.idempotencyKey } : {}),
        },
        body: JSON.stringify({
          from: msg.from || brandedFrom(MISK_SENDER_NAME) || process.env.EMAIL_FROM,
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
    let res = await send()
    if (res.status === 429) {
      const wait = Math.min(Number(res.headers.get('retry-after')) || 1, 5) * 1000
      await new Promise(r => setTimeout(r, wait))
      res = await send()
    }
    const json = (await res.json().catch(() => ({}))) as { id?: string; message?: string; name?: string }
    if (!res.ok || !json.id) return { error: safeErrorText(json.message) || `Błąd wysyłki (${res.status})` }
    return { id: json.id }
  } catch (e) {
    return { error: (e as Error).message }
  }
}

/**
 * Wysyłka wielu różnych e-maili jednym żądaniem (Resend /emails/batch, do 100 w paczce) – np. komunikat biura
 * do wielu klientów. Każdy e-mail ma osobnych adresatów (nikt nie widzi cudzych adresów). Bez załączników.
 * Adresy kont demo trzeba odfiltrować wcześniej; z sesji demo nic nie wychodzi.
 */
export async function sendEmailBatch(
  msgs: Omit<EmailMessage, 'attachments' | 'authCode' | 'idempotencyKey'>[],
): Promise<{ sent: number; errors: string[] }> {
  if (!msgs.length) return { sent: 0, errors: [] }
  if (isRecoveryMode()) return { sent: 0, errors: [RECOVERY_BLOCKED_MESSAGE] }
  if (await isDemoRequest()) return { sent: 0, errors: [DEMO_BLOCKED_MESSAGE] }
  if (!emailConfigured()) return { sent: 0, errors: [EMAIL_NOT_CONFIGURED] }
  let sent = 0
  const errors: string[] = []
  for (let i = 0; i < msgs.length; i += 100) {
    const chunk = msgs.slice(i, i + 100)
    const payload = chunk.map(m => ({
      from: m.from || brandedFrom(MISK_SENDER_NAME) || process.env.EMAIL_FROM,
      to: m.to,
      cc: m.cc?.length ? m.cc : undefined,
      reply_to: m.replyTo || undefined,
      subject: m.subject,
      html: m.html,
      text: m.text,
      headers: m.headers && Object.keys(m.headers).length ? m.headers : undefined,
    }))
    const send = () =>
      fetch('https://api.resend.com/emails/batch', {
        signal: AbortSignal.timeout(30_000),
        method: 'POST',
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
    try {
      let res = await send()
      if (res.status === 429) {
        const wait = Math.min(Number(res.headers.get('retry-after')) || 1, 5) * 1000
        await new Promise(r => setTimeout(r, wait))
        res = await send()
      }
      const json = (await res.json().catch(() => ({}))) as { data?: { id?: string }[]; message?: string }
      if (!res.ok) errors.push(safeErrorText(json.message) || `Błąd wysyłki (${res.status})`)
      else sent += (json.data ?? []).filter(d => d?.id).length || chunk.length
    } catch (e) {
      errors.push((e as Error).message)
    }
    // Resend: 2 żądania na sekundę
    if (i + 100 < msgs.length) await new Promise(r => setTimeout(r, 600))
  }
  return { sent, errors }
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

/**
 * Prosty HTML z tekstu, bez szablonu: tylko listy pisane przez osobę (odpowiedź na maila, wiadomość do klienta).
 * Powiadomienia z programu: notificationEmailHtml, wiadomości firmy: companyEmailHtml (lib/email/brand-layout.ts).
 */
export function textToHtml(text: string): string {
  const body = esc(text)
    .split(/\n{2,}/)
    .map(
      p =>
        `<p style="margin:0 0 14px">${p.replace(/\n/g, '<br>').replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>')}</p>`,
    )
    .join('')
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#111;max-width:600px">${body}</div>`
}
