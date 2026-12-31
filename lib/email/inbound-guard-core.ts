import { bareEmail, type InboundAttachment } from './inbound-core'

/**
 * Ochrona adresów firm (…@pl.misk.work) – czyste funkcje (bez bazy), testy w tests/email-inbound-guard.test.ts.
 *
 * Co chroni:
 * - zgadywanie adresów: maile na nieistniejące adresy są zapisywane (email_inbound_rejected), a nadawca, który
 *   w godzinę trafi w PROBE_LIMIT różnych nieistniejących adresów, jest blokowany na 24 h dla wszystkich firm,
 * - zalew maili: ponad FLOOD_LIMIT maili w godzinę od jednego nadawcy → kolejne czekają w kwarantannie,
 * - podszywanie się i wirusy: mail z niebezpiecznym załącznikiem (.exe, .js, makra…), archiwum od niepotwierdzonego
 *   nadawcy albo z nieudaną weryfikacją DMARC/SPF trafia do kwarantanny (/nimda/poczta) zamiast do firmy,
 * - skaner zawartości: PDF ze skryptem, Office z makrami, plik programu albo ZIP z programem w środku nie jest zapisywany.
 */

export {
  PROBE_LIMIT,
  PROBE_DOMAIN_LIMIT,
  FLOOD_LIMIT,
  GLOBAL_ALERT,
  AUTO_BLOCK_HOURS,
  GUARD_RETENTION_DAYS,
} from './inbound-guard-limits'
import { FLOOD_LIMIT, PROBE_DOMAIN_LIMIT, PROBE_LIMIT } from './inbound-guard-limits'

/** Domeny dużych skrzynek: nie blokujemy całej domeny, tylko konkretny adres. */
export const FREE_MAIL_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'wp.pl',
  'o2.pl',
  'onet.pl',
  'onet.eu',
  'op.pl',
  'interia.pl',
  'interia.eu',
  'poczta.fm',
  'gazeta.pl',
  'tlen.pl',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'msn.com',
  'yahoo.com',
  'icloud.com',
  'me.com',
  'proton.me',
  'protonmail.com',
  'gmx.com',
  'gmx.de',
  'gmx.net',
  'web.de',
  'aol.com',
  'yandex.ru',
  'mail.ru',
  'ukr.net',
  'seznam.cz',
])

/** Nasze domeny: mail „od MiSK” bez potwierdzenia DMARC to podszywanie się. */
export const OWN_DOMAINS = ['misk.work', 'mojasuperksiegowa.pl']

/** Rozszerzenia programów, skryptów i plików z makrami – nigdy nie zapisujemy, mail idzie do kwarantanny. */
export const DANGEROUS_EXT = new Set([
  'exe',
  'scr',
  'com',
  'pif',
  'bat',
  'cmd',
  'msi',
  'msix',
  'msp',
  'appx',
  'ps1',
  'psm1',
  'psd1',
  'vbs',
  'vbe',
  'js',
  'jse',
  'mjs',
  'wsf',
  'wsh',
  'hta',
  'jar',
  'lnk',
  'reg',
  'cpl',
  'dll',
  'sys',
  'scf',
  'inf',
  'url',
  'iso',
  'img',
  'vhd',
  'vhdx',
  'apk',
  'dmg',
  'pkg',
  'app',
  'sh',
  'html',
  'htm',
  'xhtml',
  'shtml',
  'svg',
  'chm',
  'one',
  'docm',
  'dotm',
  'xlsm',
  'xltm',
  'xlam',
  'pptm',
  'potm',
  'ppam',
  'ppsm',
  'sldm',
  'xll',
  'library-ms',
  'settingcontent-ms',
])

/** Archiwa: zawartości nie widać z nazwy, więc od niepotwierdzonego nadawcy idą do kwarantanny. */
export const ARCHIVE_EXT = new Set([
  'zip',
  'rar',
  '7z',
  'gz',
  'tgz',
  'tar',
  'cab',
  'arj',
  'ace',
  'xz',
  'bz2',
  'lzh',
  'z',
])

/** Znaki, którymi ukrywa się prawdziwe rozszerzenie („faktura‮fdp.exe” wygląda jak „faktura exe.pdf”). */
const BIDI_RE = /[‪-‮⁦-⁩‎‏]/

function extOf(name: string): string {
  const n = name
    .trim()
    .toLowerCase()
    .replace(/[.\s]+$/, '')
  const i = n.lastIndexOf('.')
  return i >= 0 ? n.slice(i + 1) : ''
}

export type AttachmentRisk = { level: 'danger' | 'archive'; reason: string } | null

/** Ocena załącznika po samej nazwie i typie (zanim go pobierzemy). */
export function attachmentRisk(a: Pick<InboundAttachment, 'filename' | 'content_type'>): AttachmentRisk {
  const name = String(a.filename ?? '')
  const ct = String(a.content_type ?? '').toLowerCase()
  const label = name || 'plik bez nazwy'
  if (BIDI_RE.test(name)) return { level: 'danger', reason: `${label}: nazwa z ukrytym odwróceniem tekstu` }
  const ext = extOf(name)
  if (DANGEROUS_EXT.has(ext)) return { level: 'danger', reason: `${label}: plik .${ext} (program, skrypt albo makra)` }
  if (
    /x-msdownload|x-msdos-program|x-executable|x-dosexec|javascript|vbscript|x-sh\b|hta|x-ms-shortcut|macroenabled/.test(
      ct,
    )
  )
    return { level: 'danger', reason: `${label}: typ ${ct.split(';')[0]}` }
  // „faktura.pdf.exe” łapie się wyżej; „faktura.exe.pdf” – program udający dokument
  const parts = name.toLowerCase().split('.').slice(1, -1)
  if (parts.some(p => DANGEROUS_EXT.has(p.trim()) && p.trim() !== 'url'))
    return { level: 'danger', reason: `${label}: podwójne rozszerzenie` }
  if (ARCHIVE_EXT.has(ext) || /zip|rar|7z|x-tar|gzip|x-compressed/.test(ct))
    return { level: 'archive', reason: `${label}: archiwum (zawartości nie widać)` }
  return null
}

export type AuthResult = 'pass' | 'fail' | 'softfail' | 'neutral' | 'none' | 'unknown'
export interface MailAuth {
  spf: AuthResult
  dkim: AuthResult
  dmarc: AuthResult
  /** false = nie było nagłówka Authentication-Results (nie oceniamy) */
  known: boolean
}

const RANK: Record<AuthResult, number> = { fail: 0, softfail: 1, neutral: 2, none: 3, unknown: 3, pass: 4 }

/**
 * Wynik SPF / DKIM / DMARC z nagłówków Authentication-Results. Nadawca może sam dopisać taki nagłówek
 * (np. podrobione „dmarc=pass”), więc przy kilku wynikach liczy się NAJGORSZY, a DMARC „pass” wymaga jeszcze,
 * żeby header.from (gdy jest podany) był domeną nadawcy z From.
 */
export function parseMailAuth(headers: Record<string, unknown> | null | undefined, fromEmail?: string): MailAuth {
  const out: MailAuth = { spf: 'unknown', dkim: 'unknown', dmarc: 'unknown', known: false }
  if (!headers) return out
  const raw = Object.entries(headers)
    .filter(([k]) => k.toLowerCase() === 'authentication-results')
    .flatMap(([, v]) => (Array.isArray(v) ? v : [v]))
    .map(v => String(v ?? ''))
    .join(';')
  if (!raw.trim()) return out
  out.known = true
  const norm = (v: string): AuthResult =>
    v === 'hardfail' || v === 'permerror' || v === 'temperror'
      ? 'fail'
      : ((['pass', 'fail', 'softfail', 'neutral', 'none'] as const).find(x => x === v) ?? 'none')
  const pick = (key: 'spf' | 'dkim' | 'dmarc'): AuthResult => {
    const all = [...raw.matchAll(new RegExp(`\\b${key}=([a-z]+)`, 'gi'))].map(m => norm(m[1].toLowerCase()))
    if (!all.length) return 'none'
    return all.reduce((w, v) => (RANK[v] < RANK[w] ? v : w))
  }
  out.spf = pick('spf')
  out.dkim = pick('dkim')
  out.dmarc = pick('dmarc')
  if (out.dmarc === 'pass' && fromEmail) {
    const domain = senderDomain(fromEmail)
    const claimed = [...raw.matchAll(/\bdmarc=pass\b[^;]*?header\.from=([a-z0-9.-]+)/gi)].map(m => m[1].toLowerCase())
    if (!domain || claimed.some(d => d !== domain && !domain.endsWith(`.${d}`))) out.dmarc = 'none'
  }
  return out
}

export const senderDomain = (fromEmail: string) => {
  const e = bareEmail(fromEmail)
  return e.includes('@') ? e.slice(e.lastIndexOf('@') + 1) : ''
}

const isOwnDomain = (domain: string) => OWN_DOMAINS.some(d => domain === d || domain.endsWith(`.${d}`))

/**
 * Powody, dla których mail do firmy czeka na sprawdzenie przez administrację (pusta lista = dostarczamy).
 * `recentFromSender` = ile maili od tego nadawcy przyszło w ostatniej godzinie (do wszystkich firm).
 */
export function quarantineReasons(o: {
  fromEmail: string
  attachments: Pick<InboundAttachment, 'filename' | 'content_type'>[]
  auth: MailAuth
  recentFromSender: number
}): string[] {
  const reasons: string[] = []
  const domain = senderDomain(o.fromEmail)
  const verified = o.auth.dmarc === 'pass'
  for (const a of o.attachments) {
    const r = attachmentRisk(a)
    if (r?.level === 'danger') reasons.push(`Niebezpieczny załącznik – ${r.reason}`)
    else if (r?.level === 'archive' && !verified) reasons.push(`Archiwum od niepotwierdzonego nadawcy – ${r.reason}`)
  }
  if (o.auth.known) {
    if (o.auth.dmarc === 'fail') reasons.push(`Nadawca podszywa się pod domenę ${domain || '?'} (DMARC: niezgodny)`)
    else if (!verified && o.auth.spf === 'fail' && o.auth.dkim !== 'pass')
      reasons.push(`Serwer nadawcy nie ma prawa wysyłać z domeny ${domain || '?'} (SPF: niezgodny, brak podpisu DKIM)`)
  }
  if (domain && isOwnDomain(domain) && !verified) reasons.push(`Mail „od MiSK” (${domain}) bez potwierdzenia nadawcy`)
  if (!domain) reasons.push('Brak adresu nadawcy')
  if (o.recentFromSender >= FLOOD_LIMIT)
    reasons.push(`Zalew maili: ${o.recentFromSender} od tego nadawcy w ostatniej godzinie`)
  return reasons
}

/**
 * Wpis do automatycznej blokady po zgadywaniu adresów: adres nadawcy, a przy firmowej domenie (nie gmail.com itp.)
 * i wielu próbach z różnych adresów tej domeny – cała domena. null = jeszcze nie blokujemy.
 */
export function probeBlockTarget(o: {
  fromEmail: string
  distinctFromSender: number
  distinctFromDomain: number
}): string | null {
  const from = bareEmail(o.fromEmail)
  const domain = senderDomain(from)
  if (domain && !FREE_MAIL_DOMAINS.has(domain) && !isOwnDomain(domain) && o.distinctFromDomain >= PROBE_DOMAIN_LIMIT)
    return `@${domain}`
  if (from.includes('@') && o.distinctFromSender >= PROBE_LIMIT) return from
  return null
}

/** Czy blokada (adres albo „@domena”, także subdomeny) obejmuje nadawcę. */
export function blockMatches(fromEmail: string, entry: string): boolean {
  const from = bareEmail(fromEmail)
  const e = entry.toLowerCase()
  if (!e.startsWith('@')) return e === from
  const d = e.slice(1)
  const domain = senderDomain(from)
  return domain === d || domain.endsWith(`.${d}`)
}

/** Adresy w naszych domenach z listy adresatów (do historii maili na nieistniejące adresy). */
export function ourRecipients(recipients: unknown[], domains: readonly string[]): string[] {
  const accepted = new Set(domains.map(d => d.toLowerCase()))
  const out = new Set<string>()
  for (const r of recipients) {
    if (typeof r !== 'string') continue
    const addr = bareEmail(r)
    const at = addr.lastIndexOf('@')
    if (at > 0 && accepted.has(addr.slice(at + 1))) out.add(addr.slice(0, 200))
  }
  return [...out]
}

// ——— Skaner zawartości (po pobraniu pliku) ———

const latin1 = (b: Uint8Array, start = 0, end = b.length) =>
  Buffer.from(b.buffer, b.byteOffset + start, end - start).toString('latin1')

const startsWith = (b: Uint8Array, sig: number[]) => sig.every((x, i) => b[i] === x)

/** Nazwy plików w archiwum ZIP (z katalogu centralnego) i czy któryś jest zaszyfrowany. */
export function zipEntries(b: Uint8Array): { names: string[]; encrypted: boolean } {
  const names: string[] = []
  let encrypted = false
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  for (let i = 0; i + 46 <= b.length && names.length < 5000; i++) {
    if (b[i] !== 0x50 || b[i + 1] !== 0x4b || b[i + 2] !== 0x01 || b[i + 3] !== 0x02) continue
    const flags = view.getUint16(i + 8, true)
    const nameLen = view.getUint16(i + 28, true)
    const extraLen = view.getUint16(i + 30, true)
    const commentLen = view.getUint16(i + 32, true)
    if (i + 46 + nameLen > b.length) break
    names.push(latin1(b, i + 46, i + 46 + nameLen))
    if (flags & 1) encrypted = true
    i += 45 + nameLen + extraLen + commentLen
  }
  return { names, encrypted }
}

/**
 * Skaner pobranego pliku: zwraca powód zatrzymania albo null (plik bezpieczny do zapisu).
 * Nie zastępuje antywirusa, ale łapie typowe sposoby przemycenia wirusa w „fakturze”.
 */
export function scanFileBytes(fileName: string, bytes: Uint8Array): string | null {
  const name = fileName || 'plik'
  if (bytes.length < 4) return null
  // Program Windows / Linux / Mac niezależnie od nazwy
  if (startsWith(bytes, [0x4d, 0x5a])) return `${name}: to program Windows (EXE), nie dokument`
  if (startsWith(bytes, [0x7f, 0x45, 0x4c, 0x46])) return `${name}: to program (ELF), nie dokument`
  if (startsWith(bytes, [0xcf, 0xfa, 0xed, 0xfe]) || startsWith(bytes, [0xca, 0xfe, 0xba, 0xbe]))
    return `${name}: to program (Mac), nie dokument`
  // PDF ze skryptem albo poleceniem uruchomienia programu
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46]) || latin1(bytes, 0, Math.min(1024, bytes.length)).includes('%PDF')) {
    const t = latin1(bytes)
    if (/\/JavaScript\b|\/JS\s*[(<\[\/]|\/JS\s+\d+\s+\d+\s+R/.test(t)) return `${name}: PDF zawiera skrypt (JavaScript)`
    if (/\/Launch\b/.test(t)) return `${name}: PDF próbuje uruchomić program (/Launch)`
    return null
  }
  // Stary Office (.doc, .xls) z makrami
  if (startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0])) {
    const t = latin1(bytes)
    const u16 = Buffer.from('_VBA_PROJECT', 'utf16le').toString('latin1')
    if (
      t.includes('_VBA_PROJECT') ||
      t.includes(u16) ||
      t.includes(Buffer.from('Macros', 'utf16le').toString('latin1'))
    )
      return `${name}: dokument Office z makrami`
    return null
  }
  // ZIP: Office z makrami (vbaProject.bin), program w środku, zaszyfrowane archiwum (nie da się sprawdzić)
  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) || startsWith(bytes, [0x50, 0x4b, 0x05, 0x06])) {
    const { names, encrypted } = zipEntries(bytes)
    if (names.some(n => /(^|\/)vbaproject\.bin$/i.test(n))) return `${name}: dokument Office z makrami`
    const bad = names.find(n => {
      const r = attachmentRisk({ filename: n.split('/').pop() ?? n })
      return r?.level === 'danger'
    })
    if (bad) return `${name}: w archiwum jest niebezpieczny plik (${bad.split('/').pop()})`
    if (encrypted) return `${name}: archiwum z hasłem – nie da się sprawdzić zawartości`
    return null
  }
  // RAR / 7z: nie rozpakowujemy – zawartości nie da się sprawdzić
  if (startsWith(bytes, [0x52, 0x61, 0x72, 0x21])) return `${name}: archiwum RAR – nie da się sprawdzić zawartości`
  if (startsWith(bytes, [0x37, 0x7a, 0xbc, 0xaf])) return `${name}: archiwum 7z – nie da się sprawdzić zawartości`
  return null
}
