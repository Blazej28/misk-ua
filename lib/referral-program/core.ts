import { round2 } from '@/lib/utils'
/**
 * Program polecający – czyste obliczenia (bez bazy), wspólne dla serwera i testów.
 *
 * Zasady:
 * - poziom 1: polecający dostaje l1Pct (domyślnie 5%) od każdej opłaconej faktury abonamentowej poleconej firmy,
 * - poziom 2: polecający poleconego dostaje l2Pct (domyślnie 3,5%), poziom 3 l3Pct (domyślnie 1,5%; 0 = wyłączony) – dalej łańcuch nie idzie,
 * - polecającym jest link: prywatny osoby albo link firmy (Właściciel / Administrator); prowizja należy do linku,
 * - podstawa = pełna kwota netto faktury, czyli przed rabatem z programu i przed odliczeniem
 *   prowizji samego poleconego (nikt nie traci na tym, że jego polecony sam dużo poleca),
 * - prowizje najpierw pomniejszają fakturę polecającego za MiSK (najwyżej do zera), nadwyżka czeka w saldzie.
 */

export interface ReferralSettings {
  enabled: boolean
  l1Pct: number
  l2Pct: number
  /** Poziom 3 (polecający polecającego polecającego); 0 = brak trzeciego poziomu. */
  l3Pct: number
  /** Rabat dla nowej, poleconej firmy (% od jej faktur za MiSK); 0 = bez rabatu. */
  discountPct: number
  /** Od której daty wystawienia liczymy faktury (YYYY-MM-DD). */
  startDate: string
}

export const DEFAULT_SETTINGS: ReferralSettings = {
  enabled: true,
  l1Pct: 5,
  l2Pct: 3.5,
  l3Pct: 1.5,
  discountPct: 0,
  startDate: '2026-12-01',
}

const DATE = /^\d{4}-\d{2}-\d{2}$/

export { round2 }

function pct(v: unknown, fallback: number): number {
  const n = typeof v === 'string' ? Number(v.replace(',', '.')) : Number(v)
  if (!Number.isFinite(n) || n < 0 || n > 50) return fallback
  return round2(n)
}

/** Ustawienia z system_settings (JSON); błędne pola zastępujemy domyślnymi. */
export function parseSettings(raw: unknown): ReferralSettings {
  let o: Record<string, unknown> = {}
  if (typeof raw === 'string') {
    try {
      o = JSON.parse(raw) ?? {}
    } catch {
      o = {}
    }
  } else if (raw && typeof raw === 'object') o = raw as Record<string, unknown>
  return {
    enabled: o.enabled === undefined ? DEFAULT_SETTINGS.enabled : o.enabled === true,
    l1Pct: pct(o.l1Pct, DEFAULT_SETTINGS.l1Pct),
    l2Pct: pct(o.l2Pct, DEFAULT_SETTINGS.l2Pct),
    l3Pct: pct(o.l3Pct, DEFAULT_SETTINGS.l3Pct),
    discountPct: pct(o.discountPct, DEFAULT_SETTINGS.discountPct),
    startDate: typeof o.startDate === 'string' && DATE.test(o.startDate) ? o.startDate : DEFAULT_SETTINGS.startDate,
  }
}

/** Walidacja ustawień z formularza superadmina. */
export function cleanSettings(b: Record<string, unknown>): ReferralSettings | { error: string } {
  const num = (v: unknown) => (typeof v === 'string' ? Number(v.replace(',', '.')) : Number(v))
  for (const k of ['l1Pct', 'l2Pct', 'l3Pct', 'discountPct'] as const) {
    const n = (k === 'discountPct' || k === 'l3Pct') && (b[k] === undefined || b[k] === '') ? 0 : num(b[k])
    if (!Number.isFinite(n) || n < 0 || n > 50) return { error: 'Procent musi być liczbą od 0 do 50' }
  }
  if (typeof b.startDate !== 'string' || !DATE.test(b.startDate)) return { error: 'Podaj datę startu (RRRR-MM-DD)' }
  return {
    enabled: b.enabled !== false,
    l1Pct: round2(num(b.l1Pct)),
    l2Pct: round2(num(b.l2Pct)),
    l3Pct: b.l3Pct === undefined || b.l3Pct === '' ? 0 : round2(num(b.l3Pct)),
    discountPct: b.discountPct === undefined || b.discountPct === '' ? 0 : round2(num(b.discountPct)),
    startDate: b.startDate,
  }
}

/** Indywidualna stawka (null = jak w ustawieniach ogólnych). */
export function cleanOptionalPct(v: unknown): number | null | { error: string } {
  if (v === null || v === undefined || v === '') return null
  const n = typeof v === 'string' ? Number(v.replace(',', '.')) : Number(v)
  if (!Number.isFinite(n) || n < 0 || n > 50) return { error: 'Procent musi być liczbą od 0 do 50' }
  return round2(n)
}

/**
 * Podstawa prowizji: netto faktury plus to, co program polecający z niej odjął
 * (rabat poleconego i jego własne prowizje), czyli pełna kwota abonamentu.
 */
export function commissionBase(netTotal: number, referralDeductions: number): number {
  return round2(Math.max(0, Number(netTotal) || 0) + Math.max(0, Number(referralDeductions) || 0))
}

export function commissionAmount(base: number, percent: number): number {
  return round2((base * percent) / 100)
}

/**
 * Odliczenia na fakturze MiSK: najpierw rabat poleconej firmy (% od kwoty pozycji),
 * potem prowizje z salda polecającego – razem najwyżej do zera.
 */
export function invoiceDeductions(
  subtotal: number,
  discountPct: number,
  balance: number,
): { discount: number; credit: number } {
  const s = Math.max(0, round2(subtotal))
  const discount = Math.min(s, commissionAmount(s, Math.max(0, discountPct)))
  const credit = Math.min(round2(s - discount), Math.max(0, round2(balance)))
  return { discount: round2(discount), credit: round2(credit) }
}

export const cleanNipDigits = (v: unknown) => String(v ?? '').replace(/\D/g, '')

export type BlockReason = 'self' | 'same_nip' | 'nip_already_referred' | 'code_blocked'

/**
 * Blokada nadużyć przy zapisie polecenia: polecenie samego siebie, firma z NIP-em polecającego
 * albo NIP, który już raz był polecony (np. firma usunięta i założona ponownie z innego linku).
 */
export function detectAbuse(input: {
  referrerUserId: string
  referredUserId: string
  referredNip: string | null
  referrerNips: string[]
  alreadyReferredNip: boolean
  codeBlocked: boolean
}): BlockReason | null {
  if (input.codeBlocked) return 'code_blocked'
  if (input.referrerUserId === input.referredUserId) return 'self'
  const nip = cleanNipDigits(input.referredNip)
  if (nip && input.referrerNips.map(cleanNipDigits).includes(nip)) return 'same_nip'
  if (nip && input.alreadyReferredNip) return 'nip_already_referred'
  return null
}

/** Kod linku: 8 znaków bez mylących (0/O, 1/I/L). */
export function randomCode(rand: () => number = Math.random): string {
  const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
  let s = ''
  for (let i = 0; i < 8; i++) s += abc[Math.floor(rand() * abc.length)]
  return s
}

export const CODE_RE = /^[A-Z0-9]{6,12}$/

export function normalizeCode(v: unknown): string | null {
  const c = String(v ?? '')
    .trim()
    .toUpperCase()
  return CODE_RE.test(c) ? c : null
}

/** Status prowizji wg stanu faktury: tylko opłacona i nieanulowana faktura daje prowizję. */
export function commissionStatusFor(
  inv: {
    status: string | null
    payment_status: string | null
  },
  /** Faktura wystawiona na 0 zł, bo program polecający odjął całą kwotę: nie ma czego płacić, prowizja w górę łańcucha się należy. */
  nothingToPay = false,
): 'accrued' | 'reversed' | null {
  if (inv.status === 'cancelled') return 'reversed'
  if (inv.status === 'draft') return null
  return inv.payment_status === 'paid' || nothingToPay ? 'accrued' : 'reversed'
}

/** Kto może polecać jako firma: każda osoba w firmie poza księgową (każda ma własny link firmy). */
export const COMPANY_LINK_ROLES = ['company_owner', 'company_admin', 'hr', 'invoicer', 'viewer', 'employee']
/** Właściciel i Administrator: pierwszeństwo przy szukaniu firmy osoby w łańcuchu poleceń. */
export const OWNER_ADMIN_ROLES = ['company_owner', 'company_admin']

export interface LevelTwoRow {
  kind: 'company' | 'office'
  amount: number
}

/**
 * Poziom 2 i 3 dla polecającego: tylko typ (firma / biuro) i kwota prowizji. Bez nazw, dat, identyfikatorów
 * i bez informacji, kto kogo polecił; kolejność wg kwoty, żeby nie dało się dopasować wierszy do poleconych.
 */
export function anonymizeLevelTwo(rows: { kind: string; amount: number }[]): LevelTwoRow[] {
  return rows
    .map(r => ({ kind: r.kind === 'office' ? ('office' as const) : ('company' as const), amount: round2(r.amount) }))
    .sort((a, b) => b.amount - a.amount || a.kind.localeCompare(b.kind))
}

/**
 * Stawka partnerska linku (np. agencja, która sama opłaca kampanie): przez `months` miesięcy od przyjścia
 * każdej firmy z tego linku poziom 1 liczy się po `pct` zamiast zwykłej stawki; potem zwykłe stawki.
 * Dotyczy tylko firm poleconych bezpośrednio z linku i tylko tych, które przyszły od `since`.
 * Poziomy 2 i 3 zawsze po zwykłych stawkach.
 */
export interface PartnerTerms {
  pct: number
  months: number
  /** Od kiedy (RRRR-MM-DD) polecenia dostają stawkę partnerską; wcześniejsze – zwykła stawka. */
  since: string | null
}

export function partnerTerms(
  row:
    { partner_pct?: number | null; partner_months?: number | null; partner_since?: string | null } | null | undefined,
): PartnerTerms | null {
  const pct = Number(row?.partner_pct)
  const months = Number(row?.partner_months)
  if (!row || row.partner_pct === null || row.partner_pct === undefined || !(pct > 0) || !(months > 0)) return null
  return {
    pct: round2(pct),
    months: Math.round(months),
    since: row.partner_since ? String(row.partner_since).slice(0, 10) : null,
  }
}

/** Data RRRR-MM-DD przesunięta o pełne miesiące (31.01 + 1 → 28/29.02). */
export function addMonthsYmd(ymd: string, months: number): string {
  const [y, m, d] = ymd.slice(0, 10).split('-').map(Number)
  const target = new Date(Date.UTC(y, m - 1 + months, 1))
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate()
  target.setUTCDate(Math.min(d, last))
  return target.toISOString().slice(0, 10)
}

/** Do kiedy (bez tego dnia) polecenie z danego dnia ma stawkę partnerską; null = nie ma. */
export function partnerUntil(p: PartnerTerms | null, referralDate: string): string | null {
  if (!p) return null
  const day = referralDate.slice(0, 10)
  if (p.since && day < p.since) return null
  return addMonthsYmd(day, p.months)
}

/** Stawka partnerska dla faktury z dnia invoiceDate; null = liczymy zwykłą stawką. */
export function partnerPctFor(
  p: PartnerTerms | null,
  level: 1 | 2 | 3,
  referralDate: string,
  invoiceDate: string,
): number | null {
  if (level !== 1) return null
  const until = partnerUntil(p, referralDate)
  return until && invoiceDate.slice(0, 10) < until ? p!.pct : null
}

/** Walidacja stawki partnerskiej z panelu superadmina: pusty procent = wyłączona. */
export function cleanPartner(
  pctRaw: unknown,
  monthsRaw: unknown,
): { pct: number; months: number } | null | { error: string } {
  if (pctRaw === null || pctRaw === undefined || pctRaw === '' || Number(String(pctRaw).replace(',', '.')) === 0)
    return null
  const pct = Number(String(pctRaw).replace(',', '.'))
  if (!Number.isFinite(pct) || pct < 0 || pct > 50) return { error: 'Stawka partnerska musi być liczbą od 0 do 50' }
  const months = Number(monthsRaw)
  if (!Number.isInteger(months) || months < 1 || months > 120) return { error: 'Podaj liczbę miesięcy od 1 do 120' }
  return { pct: round2(pct), months }
}

/** Ile kto ma „pod sobą”: polecenia z linku na poziomie 1, 2 i 3 (tylko aktywne). */
export interface Downline {
  /** Poziom 1: polecone bezpośrednio (firmy i biura). */
  l1: number
  /** Z tego firmy (z przypiętą firmą) i osoby (różne konta, które zarejestrowały się z linku). */
  l1Companies: number
  l1People: number
  /** Poziom 2 i 3: polecone przez poleconych. */
  l2: number
  l3: number
  total: number
}

export interface DownlineRef {
  referrer_code_id: string | null
  level2_code_id: string | null
  level3_code_id: string | null
  referred_company_id: string | null
  referred_user_id: string | null
  status: string
}

const emptyDownline = (): Downline => ({ l1: 0, l1Companies: 0, l1People: 0, l2: 0, l3: 0, total: 0 })

/** Liczy dla każdego linku polecenia na poziomach 1–3 (zablokowane polecenia się nie liczą). */
export function downlineCounts(refs: DownlineRef[]): Map<string, Downline> {
  const out = new Map<string, Downline>()
  const people = new Map<string, Set<string>>()
  const get = (id: string) => {
    let d = out.get(id)
    if (!d) out.set(id, (d = emptyDownline()))
    return d
  }
  for (const r of refs) {
    if (r.status !== 'active') continue
    if (r.referrer_code_id) {
      const id = String(r.referrer_code_id)
      const d = get(id)
      d.l1++
      if (r.referred_company_id) d.l1Companies++
      if (r.referred_user_id) {
        const set = people.get(id) ?? new Set<string>()
        set.add(String(r.referred_user_id))
        people.set(id, set)
      }
    }
    if (r.level2_code_id) get(String(r.level2_code_id)).l2++
    if (r.level3_code_id) get(String(r.level3_code_id)).l3++
  }
  for (const [id, d] of out) {
    d.l1People = people.get(id)?.size ?? 0
    d.total = d.l1 + d.l2 + d.l3
  }
  return out
}

/** Naliczone prowizje linku z podziałem na poziomy (wiersze referral_commissions; cofnięte się nie liczą). */
export function commissionsByLevel(
  rows: { beneficiary_code_id: string | null; level: number; amount: number | string; status: string }[],
): Map<string, { l1: number; l2: number; l3: number }> {
  const out = new Map<string, { l1: number; l2: number; l3: number }>()
  for (const r of rows) {
    if (r.status !== 'accrued' || !r.beneficiary_code_id) continue
    const id = String(r.beneficiary_code_id)
    const e = out.get(id) ?? { l1: 0, l2: 0, l3: 0 }
    const lv = Number(r.level)
    const key = lv === 1 ? 'l1' : lv === 2 ? 'l2' : 'l3'
    e[key] = round2(e[key] + Number(r.amount))
    out.set(id, e)
  }
  return out
}
