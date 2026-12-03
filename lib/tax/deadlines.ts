/**
 * Kalendarz terminów podatkowych i ZUS dla firm biura. Terminy przypadające w sobotę, niedzielę
 * albo święto przesuwają się na najbliższy dzień roboczy (art. 12 § 5 Ordynacji podatkowej).
 * Bez importów serwerowych.
 */
import { zusDueDay } from '@/lib/zus/status'

export interface DeadlineProfile {
  id: string
  name: string
  legal_form: string | null
  tax_form: string | null
  vat_payer: boolean
  jpk_period: 'M' | 'K'
  accounting_records: string | null
  hasEmployees: boolean
  pitQuarterly: boolean
  citQuarterly: boolean
}

export interface Deadline {
  date: string
  nominal: string
  companyId: string
  company: string
  code: string
  label: string
  period: string
  kind: 'vat' | 'pit' | 'cit' | 'zus' | 'payer' | 'annual' | 'report'
}

const iso = (d: Date) => d.toISOString().slice(0, 10)
const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d))
const pad = (n: number) => String(n).padStart(2, '0')

function easter(y: number) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1
  return utc(y, month, day)
}

const holidayCache = new Map<number, Set<string>>()
/** Dni ustawowo wolne od pracy w Polsce (z Wigilią od 2025 r.). */
export function holidays(y: number): Set<string> {
  if (holidayCache.has(y)) return holidayCache.get(y)!
  const e = easter(y)
  const plus = (n: number) => iso(new Date(e.getTime() + n * 86400000))
  const fixed = ['01-01', '01-06', '05-01', '05-03', '08-15', '11-01', '11-11', '12-25', '12-26', ...(y >= 2025 ? ['12-24'] : [])].map(md => `${y}-${md}`)
  const s = new Set([...fixed, iso(e), plus(1), plus(49), plus(60)])
  holidayCache.set(y, s)
  return s
}

export function isWorkingDay(dateIso: string) {
  const d = new Date(dateIso + 'T12:00:00Z')
  const wd = d.getUTCDay()
  return wd !== 0 && wd !== 6 && !holidays(d.getUTCFullYear()).has(dateIso)
}

export function nextWorkingDay(dateIso: string) {
  let d = dateIso
  while (!isWorkingDay(d)) d = iso(new Date(new Date(d + 'T12:00:00Z').getTime() + 86400000))
  return d
}

const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate()
const isJdg = (p: DeadlineProfile) => !p.legal_form || p.legal_form === 'jdg' || p.legal_form === 'spolka_cywilna'
const isCit = (p: DeadlineProfile) => ['cit_19', 'cit_9', 'estonski_cit'].includes(p.tax_form ?? '') || ['spolka_zoo', 'spolka_akcyjna', 'prosta_spolka_akcyjna', 'spolka_komandytowa', 'spolka_komandytowo_akcyjna'].includes(p.legal_form ?? '')
const fullBooks = (p: DeadlineProfile) => p.accounting_records === 'pelna_ksiegowosc' || isCit(p)

/** Terminy dla jednej firmy w przedziale dat [from, to] (włącznie). */
export function deadlinesFor(p: DeadlineProfile, from: string, to: string): Deadline[] {
  const out: Deadline[] = []
  const push = (nominal: string, code: string, label: string, period: string, kind: Deadline['kind']) => {
    const date = nextWorkingDay(nominal)
    if (date >= from && date <= to) out.push({ date, nominal, companyId: p.id, company: p.name, code, label, period, kind })
  }
  const y0 = Number(from.slice(0, 4)) - 1
  const y1 = Number(to.slice(0, 4))
  for (let y = y0; y <= y1; y++) {
    for (let m = 1; m <= 12; m++) {
      // obowiązki za miesiąc m roku y, płatne w miesiącu następnym
      const ny = m === 12 ? y + 1 : y
      const nm = m === 12 ? 1 : m + 1
      const per = `${pad(m)}/${y}`
      const q = Math.ceil(m / 3)
      const quarterEnd = m % 3 === 0
      if (p.vat_payer) {
        if (p.jpk_period === 'M') push(`${ny}-${pad(nm)}-25`, 'JPK_V7M', 'JPK_V7M i zapłata VAT', per, 'vat')
        else push(`${ny}-${pad(nm)}-25`, 'JPK_V7K', quarterEnd ? `JPK_V7K z deklaracją i zapłata VAT za ${q} kw.` : 'JPK_V7K (ewidencja)', per, 'vat')
      }
      push(`${ny}-${pad(nm)}-${zusDueDay(p.legal_form)}`, 'ZUS', 'Składki ZUS (DRA) i zapłata', per, 'zus')
      if (p.hasEmployees) push(`${ny}-${pad(nm)}-20`, 'PIT-4', 'Zaliczki PIT pracowników (PIT-4)', per, 'payer')
      if (isJdg(p) && ['skala', 'liniowy', 'ryczalt'].includes(p.tax_form ?? '')) {
        const label = p.tax_form === 'ryczalt' ? 'Ryczałt od przychodów ewidencjonowanych' : 'Zaliczka PIT'
        if (!p.pitQuarterly) push(`${ny}-${pad(nm)}-20`, p.tax_form === 'ryczalt' ? 'RYCZ' : 'PIT', label, per, 'pit')
        else if (quarterEnd) push(`${ny}-${pad(nm)}-20`, p.tax_form === 'ryczalt' ? 'RYCZ' : 'PIT', `${label} za ${q} kw.`, `${q} kw. ${y}`, 'pit')
      }
      if (isCit(p) && p.tax_form !== 'estonski_cit') {
        if (!p.citQuarterly) push(`${ny}-${pad(nm)}-20`, 'CIT', 'Zaliczka CIT', per, 'cit')
        else if (quarterEnd) push(`${ny}-${pad(nm)}-20`, 'CIT', `Zaliczka CIT za ${q} kw.`, `${q} kw. ${y}`, 'cit')
      }
      if (isCit(p) && p.tax_form === 'estonski_cit') push(`${ny}-${pad(nm)}-20`, 'CIT-E', 'Estoński CIT: podatek od ukrytych zysków / wydatków niezwiązanych (jeśli wystąpiły)', per, 'cit')
    }
    // roczne — za rok y
    const yy = y + 1
    if (p.hasEmployees) {
      push(`${yy}-01-31`, 'PIT-4R', 'PIT-4R i PIT-8AR (urząd skarbowy)', String(y), 'payer')
      push(`${yy}-01-31`, 'PIT-11', 'PIT-11 do urzędu skarbowego', String(y), 'payer')
      push(`${yy}-${pad(2)}-${lastDay(yy, 2)}`, 'PIT-11P', 'PIT-11 do pracowników i zleceniobiorców', String(y), 'payer')
    }
    if (isJdg(p) && ['skala', 'liniowy', 'ryczalt'].includes(p.tax_form ?? '')) {
      const f = p.tax_form === 'ryczalt' ? 'PIT-28' : p.tax_form === 'liniowy' ? 'PIT-36L' : 'PIT-36'
      push(`${yy}-04-30`, f, `${f} — zeznanie roczne i dopłata`, String(y), 'annual')
      if (p.accounting_records === 'kpir' || p.accounting_records === 'ewidencja_przychodow')
        push(`${yy}-04-30`, p.tax_form === 'ryczalt' ? 'JPK_EWP' : 'JPK_PKPIR', p.tax_form === 'ryczalt' ? 'JPK_EWP (ewidencja przychodów) z zeznaniem' : 'JPK_PKPIR (KPiR) z zeznaniem', String(y), 'annual')
      push(`${yy}-05-20`, 'ZUS-ROCZ', 'Roczne rozliczenie składki zdrowotnej (DRA za kwiecień)', String(y), 'zus')
    }
    if (isCit(p)) {
      push(`${yy}-03-31`, 'CIT-8', p.tax_form === 'estonski_cit' ? 'CIT-8E — zeznanie roczne' : 'CIT-8 — zeznanie roczne i dopłata', String(y), 'annual')
      push(`${yy}-03-31`, 'JPK_KR_PD', 'JPK_KR_PD (księgi rachunkowe) z zeznaniem CIT', String(y), 'annual')
    }
    if (fullBooks(p)) {
      push(`${yy}-03-31`, 'SF', 'Sporządzenie sprawozdania finansowego', String(y), 'report')
      push(`${yy}-06-30`, 'SF-ZATW', 'Zatwierdzenie sprawozdania finansowego (zgromadzenie wspólników)', String(y), 'report')
      push(`${yy}-07-15`, 'SF-KRS', 'Złożenie sprawozdania w KRS / Szefie KAS (15 dni od zatwierdzenia)', String(y), 'report')
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.company.localeCompare(b.company, 'pl'))
}

/** Plik iCalendar (.ics) z terminami — do zaimportowania w Google/Outlook. */
export function deadlinesIcs(items: Deadline[]): string {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
  const escIcs = (s: string) => s.replace(/[\;,]/g, m => `\\${m}`).replace(/\n/g, '\\n')
  const ev = items.map(d => {
    const day = d.date.replace(/-/g, '')
    const next = iso(new Date(new Date(d.date + 'T12:00:00Z').getTime() + 86400000)).replace(/-/g, '')
    return ['BEGIN:VEVENT', `UID:${d.companyId}-${d.code}-${d.period.replace(/\W/g, '')}@superksiegowa`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${day}`, `DTEND;VALUE=DATE:${next}`, `SUMMARY:${escIcs(`${d.code}: ${d.company}`)}`, `DESCRIPTION:${escIcs(`${d.label} — okres ${d.period}`)}`, 'END:VEVENT'].join('\r\n')
  })
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//SuperKsiegowa//Terminy//PL', 'CALSCALE:GREGORIAN', ...ev, 'END:VCALENDAR'].join('\r\n') + '\r\n'
}
