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
  /** Rabat dla nowej, poleconej firmy (% od jej faktur za MiSK); 0 = bez rabatu (decyzja 8.12.2026: bez rabatu). */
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

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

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
export function invoiceDeductions(subtotal: number, discountPct: number, balance: number): { discount: number; credit: number } {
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
  const c = String(v ?? '').trim().toUpperCase()
  return CODE_RE.test(c) ? c : null
}

/** Status prowizji wg stanu faktury: tylko opłacona i nieanulowana faktura daje prowizję. */
export function commissionStatusFor(inv: { status: string | null; payment_status: string | null }): 'accrued' | 'reversed' | null {
  if (inv.status === 'cancelled') return 'reversed'
  if (inv.status === 'draft') return null
  return inv.payment_status === 'paid' ? 'accrued' : 'reversed'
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
