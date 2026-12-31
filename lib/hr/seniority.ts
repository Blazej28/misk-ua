/**
 * Staż pracy od 2026 (nowelizacja Kodeksu pracy, art. 30² i n.): do stażu zalicza się też umowy zlecenia
 * (z ubezpieczeniem emerytalnym i rentowym), działalność gospodarczą z opłaconymi składkami, pracę za granicą,
 * pracę w gospodarstwie rolnym. Okresy nakładające się liczy się raz. Pracodawcy prywatni stosują zmiany od 1.05.2026,
 * jednostki budżetowe i samorządowe od 1.01.2026. Pracownik ma 24 miesiące na udokumentowanie okresów (np. zaświadczeniem z ZUS).
 */

export const SENIORITY_KINDS: Record<string, string> = {
  employment: 'umowa o pracę',
  mandate: 'umowa zlecenie (składki emerytalna i rentowa)',
  business: 'działalność gospodarcza (opłacone składki)',
  abroad: 'praca za granicą',
  farm: 'gospodarstwo rolne',
  other: 'inny okres',
}

export const SENIORITY_DOCUMENTS = [
  'świadectwo pracy',
  'zaświadczenie z ZUS (US-7)',
  'zaświadczenie z KRUS',
  'dokument z zagranicy',
  'oświadczenie pracownika',
]

export const SENIORITY_PRIVATE_FROM = '2026-05-01'
export const SENIORITY_PUBLIC_FROM = '2026-01-01'
export const SENIORITY_PROOF_MONTHS = 24

/** Okresy do okresu wyczekiwania przy L4: dawne wpisy (bez rodzaju) i umowy o pracę – okresy dodane tylko do stażu się nie liczą. */
export const countsForSickness = (kind: unknown) => kind == null || kind === '' || kind === 'employment'

export const seniorityKind = (v: unknown) => (typeof v === 'string' && v in SENIORITY_KINDS ? v : 'employment')

const DAY = 86_400_000
const t = (d: string) => Date.parse(`${d}T00:00:00Z`)

export interface SeniorityPeriod {
  from: string
  to: string | null
  kind?: string | null
}

/** Łączy nakładające się i stykające okresy (od ≤ do), okres bez „do” trwa do `today`. */
export function mergePeriods(periods: SeniorityPeriod[], today: string): { from: string; to: string }[] {
  const list = periods
    .filter(p => /^\d{4}-\d{2}-\d{2}$/.test(p.from) && p.from <= today)
    .map(p => ({ from: p.from, to: !p.to || p.to > today ? today : p.to }))
    .filter(p => p.to >= p.from)
    .sort((a, b) => a.from.localeCompare(b.from))
  const out: { from: string; to: string }[] = []
  for (const p of list) {
    const last = out[out.length - 1]
    if (last && t(p.from) <= t(last.to) + DAY) {
      if (p.to > last.to) last.to = p.to
    } else out.push({ ...p })
  }
  return out
}

/** Dni kalendarzowe razem (obie daty włącznie) po połączeniu okresów. */
export function seniorityDays(periods: SeniorityPeriod[], today: string): number {
  return mergePeriods(periods, today).reduce((s, p) => s + Math.round((t(p.to) - t(p.from)) / DAY) + 1, 0)
}

/** Przeliczenie dni na lata, miesiące i dni (30 dni = miesiąc, 12 miesięcy = rok – jak przy sumowaniu okresów w kadrach). */
export function toYmd(days: number) {
  const years = Math.floor(days / 360)
  const months = Math.floor((days - years * 360) / 30)
  return { years, months, days: days - years * 360 - months * 30 }
}

export function ymdLabel(v: { years: number; months: number; days: number }) {
  const y =
    v.years === 1
      ? 'rok'
      : v.years % 10 >= 2 && v.years % 10 <= 4 && (v.years % 100 < 12 || v.years % 100 > 14)
        ? 'lata'
        : 'lat'
  const m = v.months === 1 ? 'miesiąc' : v.months >= 2 && v.months <= 4 ? 'miesiące' : 'miesięcy'
  const d = v.days === 1 ? 'dzień' : 'dni'
  return `${v.years} ${y}, ${v.months} ${m}, ${v.days} ${d}`
}

/**
 * Podsumowanie stażu: łącznie, w tym nowe okresy (zlecenia, JDG, zagranica, rolnictwo) i bieżące zatrudnienie.
 * `hireDate` – zatrudnienie u tego pracodawcy (umowa o pracę) do dziś.
 */
export function senioritySummary(opts: { periods: SeniorityPeriod[]; hireDate: string | null; today: string }) {
  const all: SeniorityPeriod[] = [...opts.periods]
  if (opts.hireDate) all.push({ from: opts.hireDate, to: null, kind: 'employment' })
  const total = seniorityDays(all, opts.today)
  const employmentOnly = seniorityDays(
    all.filter(p => (p.kind ?? 'employment') === 'employment'),
    opts.today,
  )
  const byKind: Record<string, number> = {}
  for (const k of Object.keys(SENIORITY_KINDS)) {
    const d = seniorityDays(
      all.filter(p => (p.kind ?? 'employment') === k),
      opts.today,
    )
    if (d) byKind[k] = d
  }
  return {
    totalDays: total,
    total: toYmd(total),
    employmentDays: employmentOnly,
    addedByNewRules: total - employmentOnly,
    byKind,
  }
}
