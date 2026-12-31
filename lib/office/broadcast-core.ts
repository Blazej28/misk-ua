/**
 * Komunikaty biura do wielu klientów naraz (Panel biura → „Komunikaty do klientów”).
 * Czyste funkcje bez bazy: filtry klientów, odbiorcy w firmie, zmienne w treści, ochrona przed spamem.
 * Testy: tests/office-broadcast-core.test.ts.
 */
import { APP_LOCALE } from '@/lib/country'
import { noKrs, type LegalForm } from '@/lib/tax-forms'

/** Role osób w firmie klienta, do których może iść komunikat (księgowe biura nigdy). */
export const BROADCAST_ROLES = ['company_owner', 'company_admin', 'invoicer', 'hr', 'viewer', 'employee'] as const
export type BroadcastRole = (typeof BROADCAST_ROLES)[number]
export const BROADCAST_ROLE_LABELS: Record<BroadcastRole, string> = {
  company_owner: 'Właściciel',
  company_admin: 'Administrator',
  invoicer: 'Fakturzysta',
  hr: 'Kadry',
  viewer: 'Tylko podgląd',
  employee: 'Pracownik',
}
export const DEFAULT_BROADCAST_ROLES: BroadcastRole[] = ['company_owner', 'company_admin']
export const isBroadcastRole = (v: unknown): v is BroadcastRole =>
  typeof v === 'string' && (BROADCAST_ROLES as readonly string[]).includes(v)

/** Limity: jeden komunikat obejmuje do 500 firm; ten sam temat do tej samej firmy najwyżej raz na 7 dni. */
export const MAX_BROADCAST_COMPANIES = 500
export const DUPLICATE_WINDOW_DAYS = 7
/** Przerwa między wysyłkami jednej osoby (podwójne kliknięcie, pomyłka) i dzienny limit wysyłek. */
export const BROADCAST_COOLDOWN_SECONDS = 60
export const MAX_BROADCASTS_PER_DAY = 10

export interface BroadcastClient {
  id: string
  name: string
  nip: string | null
  legal_form: string | null
  tax_form: string | null
  vat_payer: boolean | null
  /** opiekun księgowy z Tablicy statusów (office_client_settings.accountant_user_id) */
  accountant_user_id: string | null
}

/** Szybkie grupy klientów nad listą. */
export const CLIENT_GROUPS = ['all', 'krs', 'jdg', 'vat', 'no_vat', 'mine'] as const
export type ClientGroup = (typeof CLIENT_GROUPS)[number]
export const CLIENT_GROUP_LABELS: Record<ClientGroup, string> = {
  all: 'Wszyscy klienci',
  krs: 'Spółki i inne w KRS',
  jdg: 'JDG i spółki cywilne',
  vat: 'Płatnicy VAT',
  no_vat: 'Zwolnieni z VAT',
  mine: 'Moi (jestem opiekunem)',
}

export interface ClientFilter {
  group?: ClientGroup
  legalForm?: string | null
  taxForm?: string | null
  search?: string | null
}

/** Podmiot w KRS: forma prawna znana i nie JDG / spółka cywilna (fundacje, stowarzyszenia też są w KRS). */
export function isKrsClient(c: Pick<BroadcastClient, 'legal_form'>): boolean {
  return !!c.legal_form && !noKrs(c.legal_form as LegalForm)
}

const fold = (s: string) => s.toLocaleLowerCase(APP_LOCALE).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l')

export function matchesClient(c: BroadcastClient, f: ClientFilter, me: string): boolean {
  switch (f.group ?? 'all') {
    case 'krs':
      if (!isKrsClient(c)) return false
      break
    case 'jdg':
      if (c.legal_form !== 'jdg' && c.legal_form !== 'spolka_cywilna') return false
      break
    case 'vat':
      if (c.vat_payer === false) return false
      break
    case 'no_vat':
      if (c.vat_payer !== false) return false
      break
    case 'mine':
      if (c.accountant_user_id !== me) return false
      break
  }
  if (f.legalForm && c.legal_form !== f.legalForm) return false
  if (f.taxForm && c.tax_form !== f.taxForm) return false
  const q = fold((f.search ?? '').trim())
  if (q) {
    const digits = q.replace(/\D/g, '')
    const nameHit = fold(c.name).includes(q)
    const nipHit = digits.length >= 3 && (c.nip ?? '').replace(/\D/g, '').includes(digits)
    if (!nameHit && !nipHit) return false
  }
  return true
}

/** Zmienne w temacie i treści: {{firma}}, {{nip}}. */
export const BROADCAST_VARS = [
  { key: 'firma', label: 'nazwa firmy klienta' },
  { key: 'nip', label: 'NIP klienta' },
] as const

export function fillVars(text: string, c: Pick<BroadcastClient, 'name' | 'nip'>): string {
  return text.replace(/\{\{\s*(firma|nip)\s*\}\}/gi, (_m, k: string) =>
    k.toLowerCase() === 'firma' ? c.name : (c.nip ?? ''),
  )
}

export function hasVars(text: string): boolean {
  return /\{\{\s*(firma|nip)\s*\}\}/i.test(text)
}

/** Osoba z firmy klienta jest odbiorcą, gdy ma jedną z wybranych ról, nie jest księgową biura ani nadawcą. */
export function pickRecipients<T extends { user_id: string; role: string }>(
  members: T[],
  roles: readonly string[],
  senderId: string,
  staffIds: ReadonlySet<string> = new Set(),
): T[] {
  const seen = new Set<string>()
  const out: T[] = []
  for (const m of members) {
    if (!m.user_id || m.user_id === senderId || staffIds.has(m.user_id)) continue
    if (m.role === 'accountant' || m.role === 'accountant_admin') continue
    if (!roles.includes(m.role) || seen.has(m.user_id)) continue
    seen.add(m.user_id)
    out.push(m)
  }
  return out
}

/** Porównanie tematów bez wielkości liter i podwójnych spacji (ochrona przed drugim wysłaniem tego samego). */
export function subjectKey(subject: string): string {
  return fold(subject).replace(/\s+/g, ' ').trim()
}

/** Czy wolno teraz wysłać: przerwa od ostatniej wysyłki i dzienny limit. Zwraca komunikat błędu albo null. */
export function rateLimitError(recentSentAt: string[], now = Date.now()): string | null {
  const times = recentSentAt.map(t => new Date(t).getTime()).filter(Number.isFinite)
  const last = Math.max(0, ...times)
  const wait = Math.ceil((last + BROADCAST_COOLDOWN_SECONDS * 1000 - now) / 1000)
  if (wait > 0) return `Poprzedni komunikat wysłano przed chwilą. Odczekaj ${wait} s.`
  const today = times.filter(t => now - t < 24 * 3600_000).length
  if (today >= MAX_BROADCASTS_PER_DAY)
    return `Limit ${MAX_BROADCASTS_PER_DAY} komunikatów na dobę – żeby klienci nie dostawali za dużo wiadomości. Spróbuj jutro.`
  return null
}

export interface BroadcastInput {
  subject: string
  body: string
  companyIds: string[]
  roles: BroadcastRole[]
  sendEmail: boolean
}

/** Sprawdza dane z formularza; zwraca poprawione dane albo komunikat błędu. */
export function validateBroadcast(raw: unknown): BroadcastInput | { error: string } {
  const r = (raw ?? {}) as Record<string, unknown>
  const clean = (v: unknown, max: number) =>
    String(v ?? '')
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
      .trim()
      .slice(0, max)
  const subject = clean(r.subject, 200)
  const body = clean(r.body, 10000)
  const companyIds = Array.isArray(r.companyIds)
    ? [...new Set(r.companyIds.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length < 100))]
    : []
  const roles = Array.isArray(r.roles) ? [...new Set(r.roles.filter(isBroadcastRole))] : []
  if (!subject) return { error: 'Wpisz temat komunikatu' }
  if (!body) return { error: 'Wpisz treść komunikatu' }
  if (!companyIds.length) return { error: 'Zaznacz co najmniej jednego klienta' }
  if (companyIds.length > MAX_BROADCAST_COMPANIES)
    return { error: `Jeden komunikat może iść najwyżej do ${MAX_BROADCAST_COMPANIES} firm` }
  if (!roles.length) return { error: 'Wybierz, do kogo w firmie klienta ma trafić komunikat' }
  return { subject, body, companyIds, roles, sendEmail: r.sendEmail === true }
}

/** Gotowe szablony (biuro może zapisać własne). Teksty ogólne, bez nazw firm. */
export const BUILTIN_TEMPLATES: { id: string; name: string; subject: string; body: string }[] = [
  {
    id: 'pkd-2025-krs',
    name: 'Zmiana PKD 2007 na PKD 2025 w KRS',
    subject: 'Zmiana kodów PKD w KRS do 31 grudnia 2026',
    body: `Szanowni Państwo,

z końcem 2026 r. kończy się okres przejściowy na zmianę kodów działalności w KRS z PKD 2007 na PKD 2025. Do 31 grudnia 2026 r. trzeba złożyć wniosek o zmianę kodów PKD przez Portal Rejestrów Sądowych (PRS, nie przez S24).

Wniosek złożony do 31.12.2026 r. wyłącznie w celu aktualizacji kodów na PKD 2025 jest zwolniony z opłaty sądowej. Jeśli przy okazji zgłaszają Państwo inne zmiany (np. adres, nowy zakres działalności), wniosek podlega zwykłej opłacie. Gdy aktualizują Państwo tylko kody na ich nowe odpowiedniki mieszczące się w dotychczasowym opisie w umowie spółki, umowy nie trzeba zmieniać.

W kreatorze wniosku o zmianę danych podmiotu zaznaczają Państwo edycję sekcji o przedmiocie działalności, bez załączników. PRS domyślnie nalicza opłatę 250 грн za formularz KRS-Z3 – należy wybrać opcję „nie dotyczy”.

W razie pytań proszę odpisać na tę wiadomość.`,
  },
  {
    id: 'dokumenty-termin',
    name: 'Przypomnienie o dokumentach za miesiąc',
    subject: 'Dokumenty za miniony miesiąc – prośba o przekazanie',
    body: `Szanowni Państwo,

uprzejmie prosimy o przekazanie wszystkich dokumentów za miniony miesiąc (faktury sprzedaży i zakupu, wyciągi, umowy) do 5. dnia miesiąca. Najprościej dodać je w aplikacji w „Moje dokumenty” albo wysłać zdjęcie przez WhatsApp.

Dziękujemy – dzięki temu zdążymy z deklaracjami bez pośpiechu.`,
  },
  {
    id: 'biuro-nieczynne',
    name: 'Biuro nieczynne (święta, urlop)',
    subject: 'Biuro nieczynne – dni wolne',
    body: `Szanowni Państwo,

informujemy, że w dniach [od–do] biuro będzie nieczynne. Pilne sprawy prosimy zgłaszać w aplikacji w Wiadomościach – odpowiemy niezwłocznie po powrocie.

Terminy podatkowe i ZUS w tym okresie są pilnowane jak zwykle.`,
  },
  {
    id: 'zmiana-przepisow',
    name: 'Zmiana przepisów (ogólny)',
    subject: 'Ważna zmiana przepisów od [data]',
    body: `Szanowni Państwo,

od [data] zmieniają się przepisy dotyczące [czego]. Co to oznacza dla Państwa firmy:
– …
– …

Co trzeba zrobić i do kiedy: …

W razie pytań proszę odpisać na tę wiadomość.`,
  },
]
