import { looksLikeTnefName } from '@/lib/files/tnef'
import crypto from 'crypto'

/**
 * Faktury z maila – czyste funkcje (bez bazy), testowane w tests/email-inbound.test.ts.
 * Każda firma ma adres <token>@<INBOUND_EMAIL_DOMAIN>; maile przychodzą przez Resend (webhook „email.received”).
 */

// UA: adresy firm do dokumentów zostają w dotychczasowej domenie (pl.misk.work to wersja PL).
export const DEFAULT_INBOUND_DOMAIN = 'dokumenty.mojasuperksiegowa.pl'

/**
 * Wszystkie domeny, na które przyjmujemy dokumenty (ten sam token działa w każdej):
 * nowy adres polskiej wersji (…@pl.misk.work) i dotychczasowy (…@dokumenty.mojasuperksiegowa.pl),
 * żeby adresy podane wcześniej kontrahentom działały dalej.
 */
export const INBOUND_DOMAINS = ['dokumenty.mojasuperksiegowa.pl'] as const

/** Domena pokazywana użytkownikom (INBOUND_EMAIL_DOMAIN w Vercel; przełącza się ją, gdy nowa domena działa w Resend). */
export function inboundDomain(): string {
  return (process.env.INBOUND_EMAIL_DOMAIN || DEFAULT_INBOUND_DOMAIN).trim().toLowerCase()
}

/** Domeny przyjmowane przy odbiorze: pokazywana + wszystkie z INBOUND_DOMAINS. */
export function acceptedInboundDomains(primary = inboundDomain()): string[] {
  return [...new Set([primary.trim().toLowerCase(), ...INBOUND_DOMAINS])]
}

/** Losowa końcówka: a–z i 2–9 (bez 0/1/l/o, żeby dało się ją przepisać z ekranu). */
const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789'
/**
 * Część adresu przed @: małe litery, cyfry, kropka i myślnik, 3–40 znaków, bez kropki/myślnika na brzegach i obok siebie.
 * Pasuje i do adresu domyślnego („kupcy-k7x2p9”), i do własnego („kupcy”), i do starych 10-znakowych.
 */
export const TOKEN_RE = /^(?=.{3,40}$)[a-z0-9]+(?:[.-][a-z0-9]+)*$/

/** Nazwy, których nie można wybrać jako własnego adresu (systemowe albo mylące). */
export const RESERVED_LOCALS = new Set([
  'faktury',
  'faktura',
  'dokumenty',
  'dokument',
  'kontakt',
  'admin',
  'administrator',
  'postmaster',
  'abuse',
  'noreply',
  'no-reply',
  'support',
  'pomoc',
  'info',
  'biuro',
  'root',
  'hostmaster',
  'webmaster',
  'mailer-daemon',
  'security',
  'superksiegowa',
  'mojasuperksiegowa',
  'miska',
  'test',
  'demo',
])

function randomPart(len: number): string {
  const bytes = crypto.randomBytes(len)
  let out = ''
  for (const b of bytes) out += ALPHABET[b % ALPHABET.length]
  return out
}

/** Słowa formy prawnej, pomijane w adresie („spółka z ograniczoną odpowiedzialnością”, „spółka akcyjna” itd.). */
const LEGAL_WORDS = new Set([
  'sp',
  'spolka',
  'spolki',
  'z',
  'o',
  'oo',
  'ograniczona',
  'odpowiedzialnoscia',
  'akcyjna',
  'komandytowa',
  'komandytowo',
  'jawna',
  'cywilna',
  'partnerska',
  'prosta',
  'sa',
  'sc',
  'sk',
  'ska',
  'spj',
  'spk',
  'ltd',
  'gmbh',
  'w',
  'likwidacji',
  'upadlosci',
])
/** Skróty rodzaju działalności przed właściwą nazwą („P.H.U. ALFA”, „PPHU Beta”). */
const TRADE_PREFIXES = new Set([
  'phu',
  'pphu',
  'fhu',
  'ppuh',
  'puh',
  'fpuh',
  'pw',
  'zuh',
  'phup',
  'pu',
  'ph',
  'fh',
  'firma',
  'fpu',
  'pphup',
])

/**
 * Nazwa firmy jako fragment adresu: pierwszy człon bez formy prawnej („KUPCY SPÓŁKA Z OGRANICZONĄ ODPOWIEDZIALNOŚCIĄ” → „kupcy”),
 * a nazwa dwuczłonowa w całości („Malowanie Wnętrz” → „malowanie-wnetrz”). Nazwa w cudzysłowie ma pierwszeństwo
 * („P.H.U. „ALFA” Jan Kowalski” → „alfa”), skróty typu PHU są pomijane.
 */
export function companySlug(name: string | null | undefined): string {
  let text = String(name ?? '')
  const quoted = /["„“”«»']([^"„“”«»']{2,})["„“”«»']/.exec(text)
  if (quoted) text = quoted[1]
  const words = text
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(o\.\s?o|s\.\s?a|s\.\s?c|s\.\s?k\.?\s?a|s\.\s?k|sp\.\s?j|sp\.\s?k)\b\.?/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(w => w && !LEGAL_WORDS.has(w))
  while (words.length > 1 && TRADE_PREFIXES.has(words[0])) words.shift()
  if (!words.length) return ''
  const two = words.join('-')
  if (words.length <= 2 && two.length <= 30) return two
  return words[0].slice(0, 30)
}

/** Adres domyślny: „nazwa-firmy-xxxxxx” (6 losowych znaków – nie do zgadnięcia), bez nazwy samo „xxxxxxxxxx”. */
export function newInboxToken(companyName?: string | null): string {
  const slug = companySlug(companyName)
  return slug ? `${slug}-${randomPart(6)}` : randomPart(10)
}

/**
 * Kolejne propozycje adresu przy pierwszym utworzeniu: sama nazwa firmy („kupcy”), a gdy zajęta –
 * nazwa z 3 cyframi („kupcy-482”), na końcu nazwa z 6 losowymi znakami. Bez nazwy – 10 losowych znaków.
 */
export function defaultInboxCandidates(companyName?: string | null): string[] {
  const slug = companySlug(companyName)
  const out: string[] = []
  if (slug.length >= 3 && TOKEN_RE.test(slug) && !RESERVED_LOCALS.has(slug)) out.push(slug)
  if (slug) for (let i = 0; i < 4; i++) out.push(`${slug}-${100 + (crypto.randomBytes(2).readUInt16BE(0) % 900)}`)
  out.push(newInboxToken(companyName), newInboxToken(companyName))
  return out
}

/** Sprawdza własny adres wpisany przez właściciela. Zwraca znormalizowany adres albo komunikat błędu. */
export function validateCustomLocal(v: string): { local: string } | { error: string } {
  const local = String(v ?? '')
    .trim()
    .toLowerCase()
    .replace(/@.*$/, '')
  if (local.length < 3) return { error: 'Adres musi mieć co najmniej 3 znaki.' }
  if (local.length > 40) return { error: 'Adres może mieć najwyżej 40 znaków.' }
  if (!TOKEN_RE.test(local))
    return {
      error: 'Dozwolone są małe litery bez polskich znaków, cyfry, kropka i myślnik (nie na początku ani na końcu).',
    }
  if (RESERVED_LOCALS.has(local)) return { error: 'Ten adres jest zarezerwowany. Wybierz inny.' }
  return { local }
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
 * Tokeny firm z listy adresatów (to / cc / received_for). Bierze tylko adresy w naszych domenach
 * i z poprawnym tokenem; bez dubli.
 */
/**
 * Stare adresy, które po zmianie dalej trafiają do tej samej skrzynki (stary token → obecny).
 * misk-kontakt@pl.misk.work → kontakt@pl.misk.work (skrzynka firmy MiSK, zmiana 17.12.2026).
 */
export const INBOX_TOKEN_ALIASES: Readonly<Record<string, string>> = {
  'misk-kontakt': 'kontakt',
}

/**
 * Domeny, w których każdy adres trafia do jednej skrzynki (domena → token skrzynki).
 * mojasuperksiegowa.pl: rekord MX wskazuje Resend (od 17.12.2026, wcześniej ImprovMX), więc
 * kontakt@mojasuperksiegowa.pl i każdy inny adres w tej domenie trafia do skrzynki firmy MiSK (kontakt@pl.misk.work).
 */
// UA: bez catch-all – poczta mojasuperksiegowa.pl trafia do skrzynki firmy MiSK w wersji PL.
export const CATCH_ALL_DOMAINS: Readonly<Record<string, string>> = {}

export function tokensFromRecipients(
  recipients: unknown[],
  domains: string | readonly string[] = acceptedInboundDomains(),
): string[] {
  const accepted = new Set((typeof domains === 'string' ? [domains] : domains).map(d => d.toLowerCase()))
  const out = new Set<string>()
  for (const r of recipients) {
    if (typeof r !== 'string') continue
    const addr = bareEmail(r)
    const at = addr.lastIndexOf('@')
    if (at < 1) continue
    const catchAll = CATCH_ALL_DOMAINS[addr.slice(at + 1)]
    if (catchAll) {
      out.add(catchAll)
      continue
    }
    if (!accepted.has(addr.slice(at + 1))) continue
    // „token+cokolwiek@…” też trafia do firmy
    const local = addr.slice(0, at).split('+')[0]
    if (TOKEN_RE.test(local)) out.add(INBOX_TOKEN_ALIASES[local] ?? local)
  }
  return [...out]
}

import { invoiceFileType } from '@/lib/files/mime'

/** Rodzaje plików, które odczytujemy jak zdjęcia faktur. */
export const INBOUND_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'] as const
/** Pozostałe pliki (Excel, Word, CSV…): zapisujemy w „Moich dokumentach” bez odczytu AI. */
export const OTHER_FILE_TYPES: Record<string, string> = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xls: 'application/vnd.ms-excel',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  csv: 'text/csv',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  doc: 'application/msword',
  odt: 'application/vnd.oasis.opendocument.text',
  rtf: 'application/rtf',
  txt: 'text/plain',
  xml: 'application/xml',
  zip: 'application/zip',
}
export const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024
export const MAX_ATTACHMENTS = 10
/** winmail.dat z Outlooka niesie wszystkie załączniki naraz – limit na całość (każdy plik ze środka do MAX_ATTACHMENT_BYTES) */
export const MAX_TNEF_BYTES = 40 * 1024 * 1024

export interface InboundAttachment {
  id: string
  filename?: string | null
  content_type?: string | null
  content_disposition?: string | null
  size?: number | null
}

/** Typ pliku: z nagłówka, a gdy to „application/octet-stream” – z rozszerzenia nazwy. */
export function attachmentType(a: Pick<InboundAttachment, 'filename' | 'content_type'>): string {
  const ct = String(a.content_type ?? '')
    .toLowerCase()
    .split(';')[0]
    .trim()
  if ((INBOUND_TYPES as readonly string[]).includes(ct)) return ct === 'image/jpg' ? 'image/jpeg' : ct
  const ext =
    String(a.filename ?? '')
      .toLowerCase()
      .split('.')
      .pop() ?? ''
  if (ext === 'pdf') return 'application/pdf'
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg'
  if (ext === 'png') return 'image/png'
  if (ext === 'webp') return 'image/webp'
  if (OTHER_FILE_TYPES[ext]) return OTHER_FILE_TYPES[ext]
  return ct === 'image/jpg' ? 'image/jpeg' : ct
}

/** Typ ogólny („application/octet-stream”) bez znanego rozszerzenia – co to jest, mówi dopiero zawartość pliku. */
const GENERIC_TYPES = [
  '',
  'application/octet-stream',
  'binary/octet-stream',
  'application/x-download',
  'application/force-download',
  'application/download',
]
/** Nazwy z portali: „Rechnung_2026-12”, „invoice.php”, „download.aspx”, „faktura.12.2026” – bez prawdziwego rozszerzenia */
const DOWNLOAD_EXT = /^(\d+|php|aspx?|jsp|do|cgi|bin|dat|download|file|tmp)$/
export function isUnknownBinary(a: Pick<InboundAttachment, 'filename' | 'content_type'>): boolean {
  if (!GENERIC_TYPES.includes(attachmentType(a))) return false
  const name = String(a.filename ?? '').toLowerCase()
  const ext = name.includes('.') ? (name.split('.').pop() ?? '') : ''
  return !ext || DOWNLOAD_EXT.test(ext)
}

/**
 * Typ załącznika do odczytu przez AI po pobraniu (z zawartości pliku): PDF, zdjęcie albo e-faktura XML.
 * Faktury z zagranicznych portali przychodzą często jako „application/octet-stream” albo bez rozszerzenia.
 * null = nie do odczytu (Excel, Word, zwykły XML…).
 */
export function mailReadableType(
  a: Pick<InboundAttachment, 'filename' | 'content_type'>,
  bytes: Uint8Array,
): string | null {
  const t = invoiceFileType(attachmentType(a), bytes)
  return t === 'image/heic' ? null : t
}

/** PDF albo zdjęcie – AI odczytuje je jak faktury; reszta (Excel, Word…) tylko się zapisuje. */
export const isReadableByAi = (a: Pick<InboundAttachment, 'filename' | 'content_type'>) =>
  (INBOUND_TYPES as readonly string[]).includes(attachmentType(a))
const isOtherFile = (a: Pick<InboundAttachment, 'filename' | 'content_type'>) =>
  Object.values(OTHER_FILE_TYPES).includes(attachmentType(a))

/**
 * Załączniki do zapisu: PDF, zdjęcia oraz Excel/Word/CSV itp., bez za dużych i bez małych obrazków osadzonych w treści
 * (logo w stopce maila ma content_disposition „inline” i zwykle kilka KB).
 */
export function pickAttachments(list: InboundAttachment[]): InboundAttachment[] {
  return list
    .filter(
      a => isReadableByAi(a) || isOtherFile(a) || isUnknownBinary(a) || looksLikeTnefName(a.filename, a.content_type),
    )
    .filter(
      a => !a.size || a.size <= (looksLikeTnefName(a.filename, a.content_type) ? MAX_TNEF_BYTES : MAX_ATTACHMENT_BYTES),
    )
    .filter(
      a => !(a.content_disposition === 'inline' && attachmentType(a).startsWith('image/') && (a.size ?? 0) < 30_000),
    )
    .slice(0, MAX_ATTACHMENTS)
}

/** Treść maila do podglądu: tekst, a gdy jest tylko HTML – HTML zamieniony na zwykły tekst. */
export function emailBodyText(e: { text?: string | null; html?: string | null }, max = 20_000): string {
  let t = String(e.text ?? '').trim()
  if (!t && e.html) {
    t = String(e.html)
      .replace(/<(script|style|head)[^>]*>[\s\S]*?<\/\1>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|tr|li|h[1-6])>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/gi, "'")
      .replace(/&amp;/gi, '&')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  }
  return t.slice(0, max)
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
  const clean = name
    .replace(/["<>\r\n\\,;]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
  return clean ? `"${clean}" <${address}>` : address
}

/**
 * Wpis na liście zablokowanych: pełny adres („jan@bat.pl”) albo cała domena („@bat.pl”, wpisana też jako „bat.pl”).
 * Zwraca znormalizowany wpis albo komunikat błędu.
 */
export function normalizeBlockedSender(v: string): { sender: string } | { error: string } {
  const raw = bareEmail(String(v ?? '')).replace(/\s+/g, '')
  if (/^[^@\s]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(raw)) return { sender: raw }
  const domain = raw.replace(/^@/, '')
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(domain)) return { sender: `@${domain}` }
  return { error: 'Wpisz adres e-mail (jan@firma.pl) albo domenę (@firma.pl).' }
}

/** Czy nadawca jest na liście zablokowanych (adres albo jego domena, także subdomena: @bat.pl blokuje faktury.bat.pl). */
export function isSenderBlocked(fromEmail: string, blocked: string[]): boolean {
  const from = bareEmail(fromEmail)
  const domain = from.slice(from.lastIndexOf('@') + 1)
  return blocked.some(b => {
    const e = b.toLowerCase()
    if (!e.startsWith('@')) return e === from
    const d = e.slice(1)
    return domain === d || domain.endsWith(`.${d}`)
  })
}
