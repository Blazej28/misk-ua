/**
 * Lista mailingowa (Poczta → „Lista mailingowa”) – logika bez bazy. Testy: tests/lista-mailingowa.test.ts.
 *
 * Zasada (art. 398 Prawa komunikacji elektronicznej, także między firmami): informacja handlowa dopiero po zgodzie.
 * Pierwszy mail tylko pyta o zgodę, oferta wychodzi po odpowiedzi „TAK”. Brak odpowiedzi = koniec, bez przypomnień.
 * Adres, na który już pisano, jest zablokowany; drugi raz tylko świadomie („na własne ryzyko”), a po odmowie albo
 * prośbie o usunięcie nigdy: zostaje w zakładce „Zablokowane”, także gdy ktoś znajdzie go i doda jeszcze raz.
 */
import { APP_TIME_ZONE } from '@/lib/country'
import type { Cell } from '@/lib/import/tabular'
import { isWorkingDay } from '@/lib/tax/deadlines'

export const CONTACT_STATUSES = [
  'new',
  'queued',
  'asking',
  'asked',
  'agreed',
  'offering',
  'offered',
  'replied',
  'refused',
  'bounced',
  'failed',
] as const
export type ContactStatus = (typeof CONTACT_STATUSES)[number]
export const STATUS_LABEL: Record<ContactStatus, string> = {
  new: 'Do wysłania',
  queued: 'W kolejce',
  asking: 'Wysyłanie',
  asked: 'Czeka na odpowiedź',
  agreed: 'Zgoda, oferta w kolejce',
  offering: 'Wysyłanie oferty',
  offered: 'Oferta wysłana',
  replied: 'Odpowiedź do przeczytania',
  refused: 'Zablokowany, nie pisać',
  bounced: 'Błędny adres',
  failed: 'Błąd wysyłki',
}

export type TemplateKind = 'ask' | 'offer'
export const DEFAULT_DAILY_LIMIT = 20
export const MAX_DAILY_LIMIT = 50
export const MAX_IMPORT_ROWS = 1000
export const MAX_CONTACTS = 5000
/** Tyle zwrotów w ciągu doby wstrzymuje wysyłkę (zła lista psuje opinię skrzynki). */
export const BOUNCE_STOP = 3

// ── Adresy i import ─────────────────────────────────────────────────────────

const EMAIL = /[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}/gi
export const cleanEmail = (v: unknown): string | null => {
  const m = String(v ?? '').match(EMAIL)
  return m?.length === 1 ? m[0].toLowerCase() : null
}

const FREE_DOMAINS =
  /^(gmail\.com|googlemail\.com|wp\.pl|o2\.pl|onet\.(pl|eu)|op\.pl|interia\.(pl|eu)|poczta\.(fm|onet\.pl)|tlen\.pl|outlook\.(com|pl)|hotmail\.com|live\.com|yahoo\.(com|pl)|icloud\.com|proton\.me|protonmail\.com)$/
export const domainOf = (email: string) => email.split('@')[1] ?? ''
export const isFreeDomain = (email: string) => FREE_DOMAINS.test(domainOf(email))

const GENERAL =
  /^(biuro|kontakt|contact|info|office|sekretariat|firma|hello|handlowy|handel|sprzedaz|oferty|bok|admin|recepcja|marketing|zamowienia|poczta|mail|hq|centrala|oddzial)/
/** Rodzaj adresu: imienny to dane osobowe, „rekrutacja@” zwykle czyta kandydatów, nie oferty. */
export function addressKind(email: string, city?: string | null): 'general' | 'candidates' | 'personal' | 'other' {
  const l = email.split('@')[0]
  if (/^(rekrutacja|praca|cv|kariera|jobs|hr)\b/.test(l)) return 'candidates'
  if (GENERAL.test(l)) return 'general'
  // „tychy.niepodleglosci@”: oddział w mieście z listy, nie osoba
  if (
    city &&
    fold(city)
      .split(/[^a-z]+/)
      .includes(l.split(/[._-]/)[0])
  )
    return 'general'
  if (/^[a-z]{2,}[._-][a-z-]{3,}$/.test(l)) return 'personal'
  return 'other'
}

export interface ImportRow {
  email: string
  name: string | null
  city: string | null
  source: string | null
  note: string | null
  /** yes = lista mówi, że firma dała zgodę (z opisem skąd), no = sprzeciw */
  consent: 'yes' | 'no' | null
  consentText: string | null
}

const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ł/g, 'l')
    .trim()

type Field = 'email' | 'name' | 'city' | 'source' | 'note' | 'consent' | 'consentText'
/** Kolejność ma znaczenie: „Skąd i kiedy zgoda” to opis zgody, a „Zgoda na oferty e-mailem” to nie adres. */
const HEADERS: [Field, RegExp][] = [
  ['consentText', /(skad|kiedy|dowod|zrodlo).*zgod/],
  ['consent', /zgod|consent/],
  ['source', /zrodlo|source|skad|strona|www|witryna|website/],
  ['email', /e-?mail|adres poczt/],
  ['name', /agencj|firm|nazw|kontrahent|klient|company|name/],
  ['city', /miast|miejscow|city/],
  ['note', /uwag|notat|komentarz|note/],
]

/** Tabela z Excela / CSV → adresy. Bez nagłówka szuka kolumny z adresami e-mail. */
export function rowsFromTable(table: Cell[][]): { rows: ImportRow[]; skipped: number; duplicates: number } {
  const text = (c: Cell | undefined) => (c == null ? '' : String(c).trim())
  let cols: Partial<Record<Field, number>> = {}
  let start = 0
  for (let r = 0; r < Math.min(table.length, 15); r++) {
    const found: Partial<Record<Field, number>> = {}
    table[r].forEach((c, i) => {
      const h = fold(text(c))
      if (!h || h.includes('@') || h.length > 60) return
      const f = HEADERS.find(([k, re]) => found[k] === undefined && re.test(h))?.[0]
      if (f) found[f] = i
    })
    if (found.email !== undefined) {
      cols = found
      start = r + 1
      break
    }
  }
  const out = new Map<string, ImportRow>()
  let skipped = 0
  let duplicates = 0
  for (const row of table.slice(start)) {
    if (!row.some(c => text(c))) continue
    const at = (f: Field) => (cols[f] === undefined ? '' : text(row[cols[f]!]))
    const email =
      cols.email === undefined ? (row.map(c => cleanEmail(c)).find(Boolean) ?? null) : cleanEmail(row[cols.email])
    if (!email) {
      skipped++
      continue
    }
    if (out.has(email)) {
      duplicates++
      continue
    }
    const c = fold(at('consent'))
    out.set(email, {
      email,
      name: at('name').slice(0, 200) || null,
      city: at('city').replace(/^-$/, '').slice(0, 100) || null,
      source: at('source').slice(0, 300) || null,
      note: at('note').slice(0, 500) || null,
      consent: /^(tak|yes|jest)\b/.test(c) ? 'yes' : /^(sprzeciw|odmowa|nie pisac)/.test(c) ? 'no' : null,
      consentText: at('consentText').slice(0, 500) || null,
    })
  }
  return { rows: [...out.values()], skipped, duplicates }
}

/** Wklejone adresy: po jednym w wierszu albo po przecinku, wspólne źródło. */
export function rowsFromText(text: string, source: string | null): ImportRow[] {
  const found = new Set((text.match(EMAIL) ?? []).map(e => e.toLowerCase()))
  return [...found].map(email => ({
    email,
    name: null,
    city: null,
    source: source?.trim().slice(0, 300) || null,
    note: null,
    consent: null,
    consentText: null,
  }))
}

/** Źródło adresu w zdaniu „Adres mam …”: „ze strony adecco.com”, „z listy PUP Gdynia”. */
export function sourcePhrase(source: string | null | undefined): string {
  const s = (source ?? '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/$/, '')
  if (!s) return ''
  if (/^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(s)) return `ze strony ${s}`
  if (/^list[ay]\s/i.test(s)) return `z listy ${s.replace(/^list[ay]\s+/i, '')}`
  if (/^(ze?|od|na)\s/i.test(s)) return s
  return `z: ${s}`
}

// ── Szablony ────────────────────────────────────────────────────────────────

export interface MailingTemplate {
  id: string
  kind: TemplateKind
  name: string
  subject: string
  body: string
}

export const DEFAULT_TEMPLATES: Omit<MailingTemplate, 'id'>[] = [
  {
    kind: 'ask',
    name: 'Pytanie o zgodę',
    subject: 'Pytanie o zgodę na kontakt',
    body: `Dzień dobry,

nazywam się {{nadawca}} i reprezentuję firmę {{nasza_firma}}.

Czy zgadzają się Państwo na otrzymanie od nas informacji handlowej na adres {{email}}? Jeśli tak, proszę odpisać TAK. Bez odpowiedzi nie napiszę ponownie.

Adres mam {{zrodlo}}. Na życzenie usunę go z listy.

{{nadawca}}
{{nasza_firma}}`,
  },
  {
    kind: 'offer',
    name: 'Oferta po zgodzie',
    subject: 'Oferta {{nasza_firma}}',
    body: `Dzień dobry,

dziękuję za zgodę. Przesyłam szczegóły oferty.

[wpisz tutaj swoją ofertę]

Chętnie odpowiem na pytania.

Pozdrawiam,
{{nadawca}}
{{nasza_firma}}`,
  },
]

export const OFFER_FOOTER =
  'Wysyłamy tę wiadomość, bo zgodzili się Państwo na otrzymywanie od nas informacji handlowych. Jeśli nie chcą ich Państwo dostawać, wystarczy odpisać NIE.'

/**
 * Nadawca i nasza firma są takie same w każdym mailu, więc na ekranie to zwykły tekst do ręcznej poprawki, a nie pola.
 * Szablony zapisane wcześniej mogą mieć jeszcze {{nadawca}} i {{nasza_firma}}; przy wysyłce znaczą to samo.
 */
export function fillSender<T extends Pick<MailingTemplate, 'subject' | 'body'>>(
  t: T,
  sender: { name: string; company: string },
): T {
  const fill = (s: string) =>
    s
      .replace(/\{\{\s*nadawca\s*\}\}/g, () => sender.name)
      .replace(/\{\{\s*nasza_firma\s*\}\}/g, () => sender.company)
      // „firmę X sp. z o.o.” na końcu zdania
      .replace(/([^.]\.)\.(?!\.)/g, '$1')
  return { ...t, subject: fill(t.subject), body: fill(t.body) }
}

export const TEMPLATE_VARS = ['firma', 'miasto', 'email', 'zrodlo', 'nadawca', 'nasza_firma'] as const
const VAR = /\{\{\s*([a-z_]+)\s*\}\}/g

/** Powód, dla którego szablonu nie można użyć (null = w porządku). */
export function templateProblem(t: Pick<MailingTemplate, 'kind' | 'subject' | 'body'>): string | null {
  if (!t.subject.trim() || !t.body.trim()) return 'Wpisz temat i treść'
  const all = `${t.subject}\n${t.body}`
  const unknown = [...all.matchAll(VAR)].find(m => !(TEMPLATE_VARS as readonly string[]).includes(m[1]))
  if (unknown) return `Nieznane pole {{${unknown[1]}}}`
  if (/\[[^\]\n]+\]/.test(all)) return 'Uzupełnij miejsca w nawiasach kwadratowych'
  if (t.kind === 'ask') {
    if (!/\{\{\s*zrodlo\s*\}\}/.test(t.body)) return 'W pytaniu o zgodę zostaw pole {{zrodlo}}: skąd masz adres'
    if (
      /https?:\/\/|www\.|\d\s*%|\d\s*(грн|₴|uah|zł|pln|eur|€)|знижк|акці[яїй]|безкоштовн|rabat|promocj|zniżk|gratis|kod\s+[A-Z0-9]{4,}/i.test(
        all,
      )
    )
      return 'Pytanie o zgodę nie może zawierać linku, ceny ani rabatu. Przenieś je do szablonu oferty'
  }
  return null
}

export function renderTemplate(
  t: Pick<MailingTemplate, 'kind' | 'subject' | 'body'>,
  c: { email: string; name: string | null; city: string | null; source: string | null },
  sender: { name: string; company: string },
): { subject: string; text: string } {
  const vars: Record<string, string> = {
    firma: c.name ?? 'Państwa firmy',
    miasto: c.city ?? '',
    email: c.email,
    zrodlo: sourcePhrase(c.source),
    nadawca: sender.name,
    nasza_firma: sender.company,
  }
  // „firmę X sp. z o.o.” na końcu zdania: bez podwójnej kropki
  const fill = (s: string) => s.replace(VAR, (_, k: string) => vars[k] ?? '').replace(/([^.]\.)\.(?!\.)/g, '$1')
  const body = fill(t.body).trim()
  return {
    subject: fill(t.subject)
      .replace(/[\r\n]+/g, ' ')
      .trim()
      .slice(0, 300),
    text: t.kind === 'offer' ? `${body}\n\n${OFFER_FOOTER}` : body,
  }
}

// ── Blokada drugiej wysyłki ─────────────────────────────────────────────────

/**
 * Czy adres można dodać do kolejki. `sentBefore` = jest w historii wysyłek firmy (także po usunięciu z listy).
 * risk = można tylko z „na własne ryzyko”, never = nie można wcale.
 */
export function queueBlock(
  c: { status: ContactStatus; source: string | null; consentAt: string | null },
  sentBefore: boolean,
): { level: 'risk' | 'never'; reason: string } | null {
  if (c.status === 'refused') return { level: 'never', reason: 'Adres zablokowany. Nie wolno do niego pisać.' }
  if (c.status === 'bounced') return { level: 'never', reason: 'Adres nie istnieje: poczta wróciła.' }
  if (['queued', 'asking', 'agreed', 'offering'].includes(c.status))
    return { level: 'never', reason: 'Adres jest już w kolejce.' }
  if (!c.source && !c.consentAt) return { level: 'never', reason: 'Wpisz, skąd masz adres. To zdanie trafia do maila.' }
  if (sentBefore) return { level: 'risk', reason: 'Na ten adres już pisano. Nie wysyłaj drugi raz.' }
  return null
}

// ── Odpowiedzi ──────────────────────────────────────────────────────────────

/** Sama nowa treść odpowiedzi, bez cytatu naszego maila. */
export function replyTop(text: string): string {
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  const cut = lines.findIndex(
    (l, i) =>
      /^\s*>/.test(l) ||
      /^\s*(-{2,}|_{5,})/.test(l) ||
      /^\s*(od|from|von|wysłano|sent|nadawca)\s*:/i.test(l) ||
      /(napisał|napisała|napisał\(a\)|pisze|wrote|schrieb)\b.*:?\s*$/i.test(l) ||
      (/^\s*(w dniu|dnia|on)\s.*\d/i.test(l) && /(napisał|pisze|wrote|:\s*$)/i.test(`${l} ${lines[i + 1] ?? ''}`)),
  )
  return (cut < 0 ? lines : lines.slice(0, cut)).join('\n').trim()
}

export type ReplyKind = 'yes' | 'no' | 'other' | 'auto' | 'bounce'

/**
 * Co znaczy odpowiedź. Ofertę wysyła tylko jasne „TAK”; wszystko niejednoznaczne czyta człowiek.
 */
export function classifyReply(m: { from: string; subject: string; text: string }): ReplyKind {
  if (/^(mailer-daemon|postmaster|mail-daemon)@/i.test(m.from)) return 'bounce'
  const subject = fold(m.subject)
  if (
    /automatyczna odpowiedz|autoresponder|auto-?reply|automatic reply|out of office|poza biurem|nieobecnosc/.test(
      subject,
    )
  )
    return 'auto'
  const top = fold(replyTop(m.text)).replace(/\s+/g, ' ')
  const core = top.replace(/^((dzien dobry|witam|szanowni panstwo|szanowny panie|czesc)( panie \p{L}+)?[\s,.!]*)+/u, '')
  if (
    /^(nie|stop|rezygnuj\w*)\b/.test(core) ||
    /\bnie (wyraz|zgadza|jestesmy zainteresowan|jestem zainteresowan|zycz|chc|prosz|przesyla|wysyla|pisz|pisa|kontakt)/.test(
      core,
    ) ||
    /pros(z|im)\w* (o )?(nie|wypis|zaprzesta)|\b(usun|wykresl|wypisa|wypisz|skasuj|skasowa|sprzeciw|unsubscribe|remove (me|us|my|our))/.test(
      core,
    )
  )
    return 'no'
  const yes =
    /^(tak|zgoda|zgadzam\w*|wyrazam\w* zgode|potwierdzam\w* zgode|pros(z|im)\w* (o )?(oferte|przeslanie|przeslac|wyslac))\b/
  // „Tak, ale…”, pytanie albo inny adres = do przeczytania przez człowieka
  if (yes.test(core) && core.length <= 400 && !/\b(nie|ale|jednak|tylko)\b|\?|@/.test(core.slice(0, 200))) return 'yes'
  return 'other'
}

/** Adresy, których dotyczy zwrot (raport serwera poczty zawiera adres odbiorcy). */
export function bouncedEmails(text: string, known: Set<string>): string[] {
  // „Opóźnienie dostarczenia” to nie błędny adres: serwer dalej próbuje
  if (/delay|opóźni|will be retried|temporar/i.test(text) && !/\b5\.\d\.\d\b|\b55[0-9]\b/.test(text)) return []
  return [...new Set((text.match(EMAIL) ?? []).map(e => e.toLowerCase()))].filter(e => known.has(e))
}

// ── Tempo wysyłki ───────────────────────────────────────────────────────────

const SEND_FROM = 9
const SEND_TO = 16
/** Przebiegi co 15 minut w godzinach wysyłki. */
const SLOTS = (SEND_TO - SEND_FROM) * 4

export function localParts(now: Date): { date: string; hour: number } {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: APP_TIME_ZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(now)
      .map(x => [x.type, x.value]),
  )
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) }
}

/** Ile maili wysłać w tym przebiegu: dni robocze 9–16, równo w ciągu dnia, nigdy ponad dzienny limit. */
export function sendQuota(now: Date, dailyLimit: number, sentToday: number): number {
  const { date, hour } = localParts(now)
  if (!isWorkingDay(date) || hour < SEND_FROM || hour >= SEND_TO) return 0
  const limit = Math.min(Math.max(dailyLimit, 1), MAX_DAILY_LIMIT)
  return Math.max(0, Math.min(Math.ceil(limit / SLOTS), limit - sentToday))
}
