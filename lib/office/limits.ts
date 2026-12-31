/**
 * Limity roczne firmy w Ukrainie liczone od sprzedaży narastająco w roku (bez importów serwerowych).
 * Program sam dobiera limity do formy opodatkowania; w ustawieniach firmy (companies.limit_settings)
 * można limit zawsze pokazać, ukryć albo wpisać własną kwotę.
 *  - обов’язкова реєстрація платником ПДВ: 1 000 000 грн оподатковуваних постачань за останні 12 місяців (п. 181.1 ПКУ),
 *  - ліміт доходу групи єдиного податку (п. 291.4 ПКУ, kwoty w lib/country/ua/stawki-2026.ts).
 * Wartości są orientacyjne (sprzedaż z faktur i kasy od 1 stycznia, nie przychód kasowy ФОП).
 */
import { APP_LOCALE } from '@/lib/country'
import { FOP_GROUPS_2026, type FopGroup } from '@/lib/country/ua/stawki-2026'
import { round2 } from '@/lib/utils'

export const LIMIT_KEYS = ['vat', 'ryczalt'] as const
export type LimitKey = (typeof LIMIT_KEYS)[number]
export type LimitMode = 'auto' | 'on' | 'off'

export interface LimitSetting {
  mode?: LimitMode
  amount?: number | null
}
export type LimitSettings = Partial<Record<LimitKey, LimitSetting>>

export type LimitLevel = 'ok' | 'near' | 'over'

export interface LimitCheck {
  key: LimitKey
  label: string
  limit: number
  used: number
  pct: number
  projected: number
  level: LimitLevel
  /** Co się stanie po przekroczeniu */
  consequence: string
  /** Skąd limit (przepis) */
  basis: string
  /** Od czego liczone (np. „sprzedaż brutto”) */
  measure: string
  /** Kwota limitu wpisana ręcznie w ustawieniach firmy */
  custom?: boolean
}

export interface LimitCompany {
  legal_form?: string | null
  tax_form?: string | null
  accounting_records?: string | null
  vat_payer?: boolean | null
  /** Ставка єдиного податку групи 3 (3 або 5); порожньо = група 1–2 */
  ryczalt_rate?: number | null
  limit_settings?: LimitSettings | null
}

/** Sprzedaż od 1 stycznia: netto (faktury), brutto, osobom prywatnym bez NIP, z kasy fiskalnej. */
export interface LimitRevenue {
  net: number
  gross?: number
  b2c?: number
  cash?: number
}

/** Обов’язкова реєстрація платником ПДВ: постачання за 12 місяців (грн). */
export const VAT_REGISTRATION_LIMIT = 1_000_000

/** Група єдиного податку: 3 – gdy wpisano stawkę 3/5%, inaczej 2 (grupy 1 nie odróżniamy, ma niższy limit). null = nie dotyczy. */
export function singleTaxGroup(c: LimitCompany): FopGroup | null {
  if (c.tax_form !== 'ryczalt') return null
  return Number(c.ryczalt_rate) > 0 ? 3 : 2
}

/** Ile dni roku minęło do `today` (dla prognozy na koniec roku). */
function yearProgress(year: number, today: string): number {
  const start = Date.UTC(year, 0, 1)
  const end = Date.UTC(year + 1, 0, 1)
  const t = Date.parse(today + 'T12:00:00Z')
  if (t >= end) return 1
  if (t <= start) return 0
  return (t - start) / (end - start)
}

export function levelFor(used: number, projected: number, limit: number): LimitLevel {
  if (used >= limit) return 'over'
  if (used >= limit * 0.8 || projected >= limit) return 'near'
  return 'ok'
}

/** Opis jednego limitu: kiedy program pokazuje go sam, ile wynosi i od czego się liczy. */
export interface LimitDefinition {
  key: LimitKey
  label: string
  /** Krótko, kogo dotyczy */
  who: string
  /** Czy program sam pokazuje ten limit tej firmie */
  auto: boolean
  limit: number
  measure: string
  consequence: string
  basis: string
}

const fmt = (n: number) => n.toLocaleString(APP_LOCALE)

/** Wszystkie limity z domyślną kwotą i informacją, czy dotyczą firmy (do ustawień i do liczenia). */
export function limitDefinitions(company: LimitCompany, year: number): LimitDefinition[] {
  const group = singleTaxGroup(company)
  // Платників єдиного податку поріг обов’язкової реєстрації не стосується (п. 181.1 ПКУ)
  const vatApplies = company.vat_payer === false && group === null
  const groupLimit = FOP_GROUPS_2026[group ?? 3].incomeLimitUah ?? 0
  return [
    {
      key: 'vat',
      label: 'Реєстрація платником ПДВ',
      who: 'компанії та ФОП на загальній системі, які не є платниками ПДВ',
      auto: vatApplies,
      limit: VAT_REGISTRATION_LIMIT,
      measure: 'продажі без ПДВ з 1 січня',
      consequence:
        'Якщо оподатковувані постачання за останні 12 місяців перевищили 1 000 000 грн, заяву на реєстрацію подають до 10 числа наступного місяця.',
      basis: `п. 181.1 ПКУ, ${fmt(VAT_REGISTRATION_LIMIT)} грн за 12 місяців`,
    },
    {
      key: 'ryczalt',
      label: `Ліміт доходу${group ? ` ${group} групи` : ' єдиного податку'} у ${year} р.`,
      who: 'ФОП і компанії на єдиному податку',
      auto: group !== null,
      limit: groupLimit,
      measure: 'продажі без ПДВ з 1 січня',
      consequence:
        'Дохід понад ліміт оподатковують за ставкою 15%, а з наступного кварталу потрібно перейти до вищої групи або на загальну систему.',
      basis: `п. 291.4 ПКУ, ${fmt(groupLimit)} грн на рік (за мінімальною зарплатою 2026 р.${year > 2026 ? '; на наступні роки сума зміниться' : ''})`,
    },
  ]
}

/** Ustawienia limitów firmy z bazy (jsonb) – tylko znane klucze i poprawne wartości. */
export function cleanLimitSettings(raw: unknown): LimitSettings {
  const out: LimitSettings = {}
  if (!raw || typeof raw !== 'object') return out
  for (const key of LIMIT_KEYS) {
    const v = (raw as Record<string, unknown>)[key]
    if (!v || typeof v !== 'object') continue
    const mode = (v as LimitSetting).mode
    const amount = Number((v as LimitSetting).amount)
    const s: LimitSetting = {}
    if (mode === 'on' || mode === 'off') s.mode = mode
    if (Number.isFinite(amount) && amount > 0 && amount < 1e12) s.amount = Math.round(amount * 100) / 100
    if (s.mode || s.amount) out[key] = s
  }
  return out
}

/**
 * Limity, które dotyczą firmy, z wykorzystaniem w roku `year` na dzień `today` (YYYY-MM-DD).
 * revenue = sprzedaż netto w UAH od 1 stycznia (liczba) albo pełne dane sprzedaży.
 */
export function limitChecks(
  company: LimitCompany,
  revenue: number | LimitRevenue,
  year: number,
  today: string,
): LimitCheck[] {
  const rev: LimitRevenue = typeof revenue === 'number' ? { net: revenue } : revenue
  const settings = cleanLimitSettings(company.limit_settings)
  const progress = yearProgress(year, today)
  // Prognoza dopiero po miesiącu roku (wcześniej za mało danych)
  const project = (v: number) => (progress >= 1 ? v : progress > 1 / 12 ? round2(v / progress) : v)
  const out: LimitCheck[] = []
  for (const d of limitDefinitions(company, year)) {
    const s = settings[d.key]
    const show = s?.mode === 'on' || (s?.mode !== 'off' && d.auto)
    if (!show) continue
    const limit = s?.amount ?? d.limit
    const used = round2(rev.net)
    const projected = project(used)
    out.push({
      key: d.key,
      label: d.label,
      limit,
      used,
      pct: limit > 0 ? Math.round((used / limit) * 1000) / 10 : 0,
      projected,
      level: levelFor(used, projected, limit),
      consequence: d.consequence,
      basis: s?.amount ? `сума з налаштувань компанії (за законом: ${fmt(d.limit)} грн – ${d.basis})` : d.basis,
      measure: d.measure,
      ...(s?.amount ? { custom: true } : {}),
    })
  }
  return out
}

export const LEVEL_LABEL: Record<LimitLevel, string> = { ok: 'у нормі', near: 'близько до ліміту', over: 'перевищено' }
export const MODE_LABEL: Record<LimitMode, string> = { auto: 'Автоматично', on: 'Завжди показувати', off: 'Сховати' }
