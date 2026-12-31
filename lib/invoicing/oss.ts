import { getVatRate, isOssRate, ossPercent } from './vat'

/**
 * Procedura OSS (unijna, dział XII rozdz. 6a ustawy o VAT): sprzedaż na odległość towarów w UE
 * i usługi dla konsumentów z innych krajów UE, opodatkowane stawką kraju konsumenta.
 * VAT rozlicza się kwartalnie w deklaracji VIU-DO (w euro), nie w JPK_V7.
 * Faktury OSS nie są objęte obowiązkiem KSeF (art. 106ga ust. 2 ustawy) — wystawiamy je poza KSeF.
 */

export interface OssCountry {
  code: string
  name: string
  /** Stawka podstawowa, potem obniżone (stan na 2026 r. — przed VIU-DO sprawdź w bazie TEDB/„VAT rates” KE) */
  rates: number[]
}

export const OSS_RATES_AS_OF = '01.2026'

export const OSS_COUNTRIES: OssCountry[] = [
  { code: 'AT', name: 'Austria', rates: [20, 13, 10] },
  { code: 'BE', name: 'Belgia', rates: [21, 12, 6] },
  { code: 'BG', name: 'Bułgaria', rates: [20, 9] },
  { code: 'HR', name: 'Chorwacja', rates: [25, 13, 5] },
  { code: 'CY', name: 'Cypr', rates: [19, 9, 5, 3] },
  { code: 'CZ', name: 'Czechy', rates: [21, 12] },
  { code: 'DK', name: 'Dania', rates: [25] },
  { code: 'EE', name: 'Estonia', rates: [24, 13, 9] },
  { code: 'FI', name: 'Finlandia', rates: [25.5, 13.5, 10] },
  { code: 'FR', name: 'Francja', rates: [20, 10, 5.5, 2.1] },
  { code: 'EL', name: 'Grecja', rates: [24, 13, 6] },
  { code: 'ES', name: 'Hiszpania', rates: [21, 10, 4] },
  { code: 'NL', name: 'Holandia', rates: [21, 9] },
  { code: 'IE', name: 'Irlandia', rates: [23, 13.5, 9, 4.8] },
  { code: 'LT', name: 'Litwa', rates: [21, 12, 9, 5] },
  { code: 'LU', name: 'Luksemburg', rates: [17, 14, 8, 3] },
  { code: 'LV', name: 'Łotwa', rates: [21, 12, 5] },
  { code: 'MT', name: 'Malta', rates: [18, 12, 7, 5] },
  { code: 'DE', name: 'Niemcy', rates: [19, 7] },
  { code: 'PT', name: 'Portugalia', rates: [23, 13, 6] },
  { code: 'RO', name: 'Rumunia', rates: [21, 11] },
  { code: 'SK', name: 'Słowacja', rates: [23, 19, 5] },
  { code: 'SI', name: 'Słowenia', rates: [22, 9.5, 5] },
  { code: 'SE', name: 'Szwecja', rates: [25, 12, 6] },
  { code: 'HU', name: 'Węgry', rates: [27, 18, 5] },
  { code: 'IT', name: 'Włochy', rates: [22, 10, 5, 4] },
]

const BY_CODE = new Map(OSS_COUNTRIES.map(c => [c.code, c]))

/** Kod kraju UE (Grecja: GR w adresie, EL w VAT). */
export function ossCountryCode(code: string | null | undefined): string | null {
  const c = String(code ?? '')
    .trim()
    .toUpperCase()
  const n = c === 'GR' ? 'EL' : c
  return BY_CODE.has(n) ? n : null
}

export function ossCountry(code: string | null | undefined): OssCountry | null {
  const c = ossCountryCode(code)
  return c ? BY_CODE.get(c)! : null
}

export type OssSupply = 'goods' | 'services'

/** Czy faktura ma pozycje w procedurze OSS (po pozycjach albo rozbiciu VAT). */
export function hasOssRates(rates: (string | null | undefined)[]): boolean {
  return rates.some(r => isOssRate(r))
}

/** Rodzaj stawki do VIU-DO: podstawowa albo obniżona. */
export function ossRateType(country: string, percent: number): 'standard' | 'reduced' {
  const c = ossCountry(country)
  return c && c.rates[0] === percent ? 'standard' : 'reduced'
}

export interface OssInvoiceRow {
  id: string
  number: string | null
  kind: string
  issue_date: string
  sale_date: string | null
  currency: string
  oss_country: string
  oss_supply: string | null
  vat_breakdown: { rate: string; net: number | string; vat: number | string }[]
  corrected_issue_date?: string | null
}

export interface ViuDoLine {
  country: string
  countryName: string
  supply: OssSupply
  rateType: 'standard' | 'reduced'
  rate: number
  net: number
  vat: number
  invoices: number
}

export interface ViuDoCorrection {
  /** Kwartał, którego dotyczy korekta, np. „2026-Q2” */
  period: string
  country: string
  countryName: string
  vat: number
  invoices: string[]
}

export interface ViuDoSummary {
  quarter: string
  from: string
  to: string
  lines: ViuDoLine[]
  corrections: ViuDoCorrection[]
  totalVat: number
  /** Waluty, dla których brakuje kursu EBC (kwoty pominięte) */
  missingRates: string[]
  invoices: {
    id: string
    number: string | null
    country: string
    currency: string
    net: number
    vat: number
    netEur: number
    vatEur: number
  }[]
}

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

/** Kwartał „RRRR-Qn” → pierwszy i ostatni dzień. */
export function quarterBounds(quarter: string): { from: string; to: string } | null {
  const m = /^(\d{4})-Q([1-4])$/.exec(quarter)
  if (!m) return null
  const y = Number(m[1])
  const q = Number(m[2])
  const from = `${y}-${String((q - 1) * 3 + 1).padStart(2, '0')}-01`
  const last = new Date(Date.UTC(y, q * 3, 0)).toISOString().slice(0, 10)
  return { from, to: last }
}

export function quarterOf(iso: string): string {
  return `${iso.slice(0, 4)}-Q${Math.floor((Number(iso.slice(5, 7)) - 1) / 3) + 1}`
}

/** Termin VIU-DO: koniec miesiąca po kwartale. */
export function viuDoDeadline(quarter: string): string {
  const b = quarterBounds(quarter)
  if (!b) return ''
  const [y, m] = b.to.split('-').map(Number)
  return new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10)
}

/**
 * Zestawienie do VIU-DO: sprzedaż z Polski wg kraju konsumpcji, rodzaju (usługi / towary) i stawki.
 * Kwoty w euro: waluta faktury przeliczona kursem EBC z ostatniego dnia kwartału
 * (`eurRates[waluta]` = ile jednostek waluty za 1 EUR; EUR = 1).
 * Korekty faktur z wcześniejszych kwartałów idą osobno (część „korekty” deklaracji, tylko kwota VAT).
 */
export function buildViuDo(quarter: string, rows: OssInvoiceRow[], eurRates: Record<string, number>): ViuDoSummary {
  const b = quarterBounds(quarter)!
  const lines = new Map<string, ViuDoLine>()
  const corr = new Map<string, ViuDoCorrection>()
  const missing = new Set<string>()
  const invoices: ViuDoSummary['invoices'] = []
  const toEur = (v: number, cur: string) => (cur === 'EUR' ? v : eurRates[cur] ? v / eurRates[cur] : NaN)

  for (const inv of rows) {
    const country = ossCountryCode(inv.oss_country)
    if (!country) continue
    const cur = (inv.currency || 'UAH').toUpperCase()
    if (cur !== 'EUR' && !eurRates[cur]) {
      missing.add(cur)
      continue
    }
    const supply: OssSupply = inv.oss_supply === 'goods' ? 'goods' : 'services'
    const isCorr = inv.kind.startsWith('KOR')
    const origQuarter = isCorr && inv.corrected_issue_date ? quarterOf(inv.corrected_issue_date) : quarter
    let invNet = 0
    let invVat = 0
    const counted = new Set<string>()
    for (const br of inv.vat_breakdown ?? []) {
      const p = ossPercent(br.rate)
      if (p === null || getVatRate(br.rate).group !== '5') continue
      const net = Number(br.net) || 0
      const vat = Number(br.vat) || 0
      invNet += net
      invVat += vat
      if (isCorr && origQuarter < quarter) {
        const key = `${origQuarter}|${country}`
        const c = corr.get(key) ?? {
          period: origQuarter,
          country,
          countryName: ossCountry(country)!.name,
          vat: 0,
          invoices: [],
        }
        c.vat += toEur(vat, cur)
        if (inv.number && !c.invoices.includes(inv.number)) c.invoices.push(inv.number)
        corr.set(key, c)
        continue
      }
      const key = `${country}|${supply}|${p}`
      const l = lines.get(key) ?? {
        country,
        countryName: ossCountry(country)!.name,
        supply,
        rateType: ossRateType(country, p),
        rate: p,
        net: 0,
        vat: 0,
        invoices: 0,
      }
      l.net += toEur(net, cur)
      l.vat += toEur(vat, cur)
      if (!counted.has(key)) {
        counted.add(key)
        l.invoices += 1
      }
      lines.set(key, l)
    }
    invoices.push({
      id: inv.id,
      number: inv.number,
      country,
      currency: cur,
      net: r2(invNet),
      vat: r2(invVat),
      netEur: r2(toEur(invNet, cur)),
      vatEur: r2(toEur(invVat, cur)),
    })
  }

  const sorted = [...lines.values()]
    .map(l => ({ ...l, net: r2(l.net), vat: r2(l.vat) }))
    .sort(
      (a, b) =>
        a.supply.localeCompare(b.supply) * -1 || a.countryName.localeCompare(b.countryName, 'pl') || b.rate - a.rate,
    )
  const corrections = [...corr.values()]
    .map(c => ({ ...c, vat: r2(c.vat) }))
    .sort((a, b) => a.period.localeCompare(b.period) || a.country.localeCompare(b.country))
  const totalVat = r2(sorted.reduce((s, l) => s + l.vat, 0) + corrections.reduce((s, c) => s + c.vat, 0))
  return {
    quarter,
    from: b.from,
    to: b.to,
    lines: sorted,
    corrections,
    totalVat,
    missingRates: [...missing].sort(),
    invoices,
  }
}

/** Data, na którą bierzemy kurs EBC: ostatni dzień kwartału (gdy brak publikacji — następny dzień publikacji). */
export function ossRateDate(quarter: string): string {
  return quarterBounds(quarter)?.to ?? ''
}
