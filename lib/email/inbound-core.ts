import crypto from 'crypto'

/**
 * Faktury z maila – czyste funkcje (bez bazy), testowane w tests/email-inbound.test.ts.
 * Każda firma ma adres <token>@<INBOUND_EMAIL_DOMAIN>; maile przychodzą przez Resend (webhook „email.received”).
 */

export const DEFAULT_INBOUND_DOMAIN = 'faktury.mojasuperksiegowa.pl'

export function inboundDomain(): string {
  return (process.env.INBOUND_EMAIL_DOMAIN || DEFAULT_INBOUND_DOMAIN).trim().toLowerCase()
}

/** Token adresu: 10 znaków a–z i 2–9 (bez 0/1/l/o, żeby dało się go przepisać z ekranu). */
const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789'
export const TOKEN_RE = /^[a-z2-9]{10}$/

export function newInboxToken(): string {
  const bytes = crypto.randomBytes(10)
  let out = ''
  for (const b of bytes) out += ALPHABET[b % ALPHABET.length]
  return out
}

export function inboxAddress(token: string, domain = inboundDomain()): string {
  return `${token}@${domain}`
}

/** Wyciąga sam adres z „Jan Kowalski <jan@firma.pl>”. */
export function bareEmail(v: string): string {
  const m = /<([^>]+)>/.exec(v)
  return (m ? m[1] : v).trim().toLowerCase()
}

/**
 * Tokeny firm z listy adresatów (to / cc / received_for). Bierze tylko adresy w naszej domenie
 * i z poprawnym tokenem; bez dubli.
 */
export function tokensFromRecipients(recipients: unknown[], domain = inboundDomain()): string[] {
  const out = new Set<string>()
  for (const r of recipients) {
    if (typeof r !== 'string') continue
    const addr = bareEmail(r)
    const at = addr.lastIndexOf('@')
    if (at < 1 || addr.slice(at + 1) !== domain) continue
    // „token+cokolwiek@…” też trafia do firmy
    const local = addr.slice(0, at).split('+')[0]
    if (TOKEN_RE.test(local)) out.add(local)
  }
  return [...out]
}

/** Rodzaje plików, które odczytujemy jak zdjęcia faktur. */
export const INBOUND_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'] as const
export const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024
export const MAX_ATTACHMENTS = 10

export interface InboundAttachment {
  id: string
  filename?: string | null
  content_type?: string | null
  content_disposition?: string | null
  size?: number | null
}

/** Typ pliku: z nagłówka, a gdy to „application/octet-stream” – z rozszerzenia nazwy. */
export function attachmentType(a: Pick<InboundAttachment, 'filename' | 'content_type'>): string {
  const ct = String(a.content_type ?? '').toLowerCase().split(';')[0].trim()
  if ((INBOUND_TYPES as readonly string[]).includes(ct)) return ct === 'image/jpg' ? 'image/jpeg' : ct
  const ext = String(a.filename ?? '').toLowerCase().split('.').pop()
  if (ext === 'pdf') return 'application/pdf'
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg'
  if (ext === 'png') return 'image/png'
  if (ext === 'webp') return 'image/webp'
  return ct === 'image/jpg' ? 'image/jpeg' : ct
}

/**
 * Załączniki do odczytu: PDF i zdjęcia, bez za dużych i bez małych obrazków osadzonych w treści
 * (logo w stopce maila ma content_disposition „inline” i zwykle kilka KB).
 */
export function pickAttachments(list: InboundAttachment[]): InboundAttachment[] {
  return list
    .filter(a => (INBOUND_TYPES as readonly string[]).includes(attachmentType(a)))
    .filter(a => !a.size || a.size <= MAX_ATTACHMENT_BYTES)
    .filter(a => !(a.content_disposition === 'inline' && attachmentType(a) !== 'application/pdf' && (a.size ?? 0) < 30_000))
    .slice(0, MAX_ATTACHMENTS)
}

/**
 * Podpis webhooka Resend (Svix): HMAC-SHA256 z „{svix-id}.{svix-timestamp}.{surowa treść}”,
 * klucz = base64 po „whsec_”. Nagłówek svix-signature: „v1,<base64> v1,<base64>”. Odrzuca stare (>5 min) żądania.
 */
export function verifySvixSignature(
  body: string,
  headers: { id: string | null; timestamp: string | null; signature: string | null },
  secret: string,
  nowMs = Date.now(),
): boolean {
  const { id, timestamp, signature } = headers
  if (!id || !timestamp || !signature || !secret) return false
  const ts = Number(timestamp)
  if (!Number.isFinite(ts) || Math.abs(nowMs / 1000 - ts) > 300) return false
  const key = Buffer.from(secret.startsWith('whsec_') ? secret.slice(6) : secret, 'base64')
  const expected = crypto.createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest()
  return signature.split(' ').some(part => {
    const [ver, sig] = part.split(',')
    if (ver !== 'v1' || !sig) return false
    const got = Buffer.from(sig, 'base64')
    return got.length === expected.length && crypto.timingSafeEqual(got, expected)
  })
}

/** Temat odpowiedzi: „Re: …” (bez podwajania „Re:”). */
export function replySubject(subject: string | null | undefined): string {
  const s = String(subject ?? '').trim()
  if (!s) return 'Re: faktura'
  return /^re:/i.test(s) ? s : `Re: ${s}`
}

/** Nazwa nadawcy w nagłówku From: bez znaków, które psują nagłówek („"<>, nowe linie). */
export function fromHeader(name: string, address: string): string {
  const clean = name.replace(/["<>\r\n\\,;]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)
  return clean ? `"${clean}" <${address}>` : address
}
