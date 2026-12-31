import type { AgencyRole } from '@/lib/team'
import { addMonths, daysBetween } from '@/lib/aml/core'
import { needsLegalization } from '@/lib/hr/legalization/assess'
import { stayByKey } from '@/lib/hr/legalization/data'
import { round2 } from '@/lib/utils'
import type { AgencyDoc } from './projects'
import { projectChange, type ProjectTerms } from './terms'

/**
 * Agencja pracy – część czysta (bez bazy): kandydaci, zamówienia firm, przydziały i obowiązki agencji.
 *
 * Podstawy: ustawa o rynku pracy i służbach zatrudnienia (wpis do KRAZ, cudzoziemcy dopiero po 2 latach od wpisu
 * i po zmianie wpisu – art. 305 ust. 3–4, informacja roczna do 31 stycznia – art. 323) oraz ustawa o zatrudnianiu
 * pracowników tymczasowych (uzgodnienia na piśmie – art. 9, limit 18 miesięcy w 36 – art. 20).
 */

export const STAGES = {
  new: 'Nowy',
  contact: 'Po rozmowie',
  offered: 'Ma propozycję pracy',
  hired: 'Zatrudniony',
  rejected: 'Zrezygnował albo odrzucony',
} as const
export type Stage = keyof typeof STAGES
export const isStage = (v: unknown): v is Stage => typeof v === 'string' && Object.hasOwn(STAGES, v)

export const CONTACT_VIA = { phone: 'Telefon', whatsapp: 'WhatsApp', viber: 'Viber', telegram: 'Telegram' } as const
export type ContactVia = keyof typeof CONTACT_VIA
export const isVia = (v: unknown): v is ContactVia => typeof v === 'string' && Object.hasOwn(CONTACT_VIA, v)

export const ORDER_STATUS = { new: 'Nowe', active: 'W realizacji', closed: 'Zakończone', lost: 'Nieaktualne' } as const
export type OrderStatus = keyof typeof ORDER_STATUS
export const isOrderStatus = (v: unknown): v is OrderStatus => typeof v === 'string' && Object.hasOwn(ORDER_STATUS, v)

export const SERVICES = {
  temp: 'Praca tymczasowa (zatrudniamy my)',
  recruitment: 'Rekrutacja (zatrudnia klient)',
  own: 'Praca u nas (własna budowa, magazyn, biuro)',
} as const
export type Service = keyof typeof SERVICES
export const isService = (v: unknown): v is Service => typeof v === 'string' && Object.hasOwn(SERVICES, v)

/** Czy do zamówienia kierujemy własnych ludzi (przy rekrutacji zatrudnia klient). */
export const takesWorkers = (o: Pick<Order, 'service'>) => o.service !== 'recruitment'

export const FOREIGNER_MODES = {
  warn: 'Pokaż ostrzeżenie',
  block: 'Nie pozwól zatrudnić',
  off: 'Nie ostrzegaj',
} as const
export type ForeignerMode = keyof typeof FOREIGNER_MODES
export const isForeignerMode = (v: unknown): v is ForeignerMode =>
  typeof v === 'string' && Object.hasOwn(FOREIGNER_MODES, v)

export interface AgencySettings {
  kraz_number: string | null
  kraz_date: string | null
  /** Od kiedy wpis obejmuje cudzoziemców (po zmianie wpisu albo z przepisu przejściowego) */
  foreigners_from: string | null
  foreigners_mode: ForeignerMode
  /** Ostatni rok, za który złożono informację roczną */
  report_year: number | null
  /** Projekt, w którym firma prowadzi agencję (np. „Tashir”); jego części to miejsca pracy i noclegi */
  project_id: string | null
}
export const NO_SETTINGS: AgencySettings = {
  kraz_number: null,
  kraz_date: null,
  foreigners_from: null,
  foreigners_mode: 'warn',
  report_year: null,
  project_id: null,
}

export interface Candidate {
  id: string
  company_id: string
  name: string
  phone: string | null
  email: string | null
  contact_via: ContactVia | null
  citizenship: string | null
  stay_basis: string | null
  stay_valid_until: string | null
  job: string | null
  city: string | null
  available_from: string | null
  stage: Stage
  source: string | null
  consent_on: string | null
  order_id: string | null
  worker_id: string | null
  notes: string | null
  /** Kto dopisał (null = zgłoszenie ze strony) */
  added_by: string | null
  created_at: string
  updated_at: string
}

export interface Order {
  id: string
  company_id: string
  client_name: string
  client_nip: string | null
  contact_name: string | null
  phone: string | null
  email: string | null
  service: Service
  job: string
  city: string | null
  headcount: number
  start_date: string | null
  end_date: string | null
  worker_rate: number | null
  client_rate: number | null
  /** Data pisemnych uzgodnień z firmą (art. 9 ustawy o pracownikach tymczasowych) */
  terms_on: string | null
  /** Miejsce pracy: projekt albo jego część */
  project_id: string | null
  /** Kolejna agencja firmy; puste = pierwsza */
  agency_id?: string | null
  /** Składki pracodawcy w % stawki brutto; null = EMPLOYER_PCT */
  employer_pct: number | null
  /** Dopłaty agencji na godzinę (nocleg, dojazd, odzież) */
  extra_cost: number | null
  status: OrderStatus
  notes: string | null
}

export interface Placement {
  id: string
  company_id: string
  order_id: string
  worker_id: string
  start_date: string
  end_date: string | null
}

/** Osoba z Kadr widoczna w module (bez PESEL i danych do wypłat). */
export interface AgencyWorker {
  id: string
  first_name: string
  last_name: string
  phone: string | null
  active: boolean
  citizenship: string | null
  stay_basis: string | null
  stay_valid_until: string | null
  work_basis: string | null
  work_valid_until: string | null
  medical_exam_valid_until: string | null
  contract_end: string | null
  contract_sign_status: 'to_sign' | 'signed' | 'scanned' | null
  /** Liczba plików w teczce osoby */
  documents: number
}
export const workerName = (w: Pick<AgencyWorker, 'first_name' | 'last_name'>) => `${w.first_name} ${w.last_name}`.trim()

export interface AgencyProject {
  id: string
  name: string
  parent_id: string | null
  kind: string
  status: string
  buyer_name: string | null
  buyer_nip: string | null
  site_address: string | null
  start_date: string | null
  end_date: string | null
  /** Warunki uzgodnione z firmą w tym projekcie */
  terms: ProjectTerms | null
}

/** Jak agencja się przedstawia; umowy i faktury są na firmę, która ją prowadzi. */
export interface AgencyBrand {
  name: string
  company: string
  /** Wersja logo do adresu obrazka; null = bez logo */
  logo: string | null
}

export interface AgencyData {
  settings: AgencySettings
  candidates: Candidate[]
  orders: Order[]
  placements: Placement[]
  workers: AgencyWorker[]
  projects: AgencyProject[]
  documents: AgencyDoc[]
  brand: AgencyBrand
  /** Osoba ma dostęp tylko do agencji: bez Kadr, Poczty i kosztów firmy */
  only: boolean
  /** Węższa rola: brygadzista (godziny swoich projektów) albo rekruter (kandydaci); null = cała agencja */
  role: AgencyRole | null
  /** Ile list godzin od brygadzistów czeka na sprawdzenie */
  submitted: number
  /** Otwarta agencja (FIRST_AGENCY albo numer jej projektu głównego) i wszystkie, które ta osoba widzi */
  agency: string
  agencies: { key: string; name: string }[]
  /**
   * Zamówienia i skierowania innych agencji tej firmy: limit 18 miesięcy i informacja roczna liczą się dla całej
   * firmy. null = są inne agencje, których ta osoba nie widzi.
   */
  rest: { orders: LegalOrder[]; placements: Placement[] } | null
}
export type LegalOrder = Pick<Order, 'id' | 'client_name' | 'client_nip' | 'service'>

const plDate = (d: string) => d.split('-').reverse().join('.')
const addDays = (day: string, n: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

// Cudzoziemcy i wpis do KRAZ

export const FOREIGNER_WAIT_MONTHS = 24

export interface ForeignerCheck {
  /** ok – nie dotyczy; info – można, ale sprawdź podstawę; stop – agencja jeszcze nie może */
  level: 'ok' | 'info' | 'stop'
  text: string
}

/** Czy agencja może już zatrudnić tę osobę. `foreigners_mode: off` wycisza ostrzeżenie. */
export function foreignerCheck(
  p: { citizenship: string | null; stay_basis: string | null },
  s: AgencySettings,
  today: string,
): ForeignerCheck {
  const ok: ForeignerCheck = { level: 'ok', text: '' }
  if (s.foreigners_mode === 'off') return ok
  if (!p.citizenship) return { level: 'info', text: 'Wpisz obywatelstwo, żeby sprawdzić, czy agencja może zatrudnić.' }
  if (!needsLegalization({ citizenship: p.citizenship })) return ok
  // Pobyt z wolnym dostępem do rynku pracy (np. pobyt stały): bez zezwolenia i oświadczenia, więc bez zasady 2 lat
  if (stayByKey(p.stay_basis)?.access === 'free') return ok
  if (s.foreigners_from && s.foreigners_from <= today) return ok
  if (p.citizenship === 'UA')
    return p.stay_basis === 'ukr'
      ? {
          level: 'info',
          text: 'Ochrona czasowa (UKR): wystarczy powiadomienie do urzędu pracy w 7 dni od rozpoczęcia pracy. Podaj w nim numer KRAZ.',
        }
      : {
          level: 'info',
          text: 'Obywatel Ukrainy: na powiadomieniu można zatrudnić. Na oświadczeniu albo zezwoleniu agencja musi czekać 2 lata od wpisu do KRAZ. Potwierdź podstawę w urzędzie pracy.',
        }
  if (!s.kraz_date)
    return {
      level: 'stop',
      text: 'Agencja może zatrudniać cudzoziemców na oświadczeniu albo zezwoleniu dopiero po 2 latach od wpisu do KRAZ. Wpisz datę wpisu w zakładce „Obowiązki agencji”.',
    }
  const from = addMonths(s.kraz_date, FOREIGNER_WAIT_MONTHS)
  return {
    level: 'stop',
    text:
      from > today
        ? `Agencja może zatrudniać cudzoziemców na oświadczeniu albo zezwoleniu dopiero po 2 latach od wpisu do KRAZ, czyli od ${plDate(from)}.`
        : 'Minęły 2 lata od wpisu do KRAZ. Złóż wniosek o zmianę wpisu, a potem wpisz w zakładce „Obowiązki agencji”, od kiedy wpis obejmuje cudzoziemców.',
  }
}

/** Zatrudnienie zablokowane ustawieniem firmy. */
export const hiringBlocked = (c: ForeignerCheck, s: AgencySettings) =>
  c.level === 'stop' && s.foreigners_mode === 'block'

// Limit 18 miesięcy u jednej firmy

export const LIMIT_MONTHS = 18
export const WINDOW_MONTHS = 36
/** Przy przerwach miesiąc liczymy jako 30 dni (art. 114 Kodeksu cywilnego). */
const LIMIT_DAYS = LIMIT_MONTHS * 30

/** Ta sama firma: po NIP, a bez niego po nazwie. */
export const clientKey = (o: Pick<Order, 'client_name' | 'client_nip'>) =>
  o.client_nip?.replace(/\D/g, '') || o.client_name.trim().toLowerCase().replace(/\s+/g, ' ')

type Period = Pick<Placement, 'start_date' | 'end_date'>

function merge(periods: Period[]): { from: string; to: string | null }[] {
  const out: { from: string; to: string | null }[] = []
  for (const p of [...periods].sort((a, b) => a.start_date.localeCompare(b.start_date))) {
    const last = out.at(-1)
    if (last && (last.to === null || p.start_date <= addDays(last.to, 1))) {
      if (last.to !== null && (p.end_date === null || p.end_date > last.to)) last.to = p.end_date
    } else out.push({ from: p.start_date, to: p.end_date })
  }
  return out
}

/**
 * Ostatni dzień, w którym osoba może jeszcze pracować u tej firmy, gdy ostatni okres trwa bez przerwy.
 * Bez wcześniejszych okresów: pełne 18 miesięcy; z przerwami: 540 dni w ruchomym oknie 36 miesięcy.
 */
export function limitDate(periods: Period[]): string | null {
  const m = merge(periods)
  const last = m.at(-1)
  if (!last) return null
  const full = addDays(addMonths(last.from, LIMIT_MONTHS), -1)
  const earlier = m.slice(0, -1).filter(p => p.to! >= addMonths(last.from, -WINDOW_MONTHS))
  if (!earlier.length) return full
  // Najdłużej 18 miesięcy bez przerwy, więc szukamy pierwszego dnia ponad limit
  for (let day = last.from; day <= full; day = addDays(day, 1)) {
    const windowFrom = addDays(addMonths(day, -WINDOW_MONTHS), 1)
    const before = earlier.reduce((sum, p) => {
      const from = p.from > windowFrom ? p.from : windowFrom
      return p.to! < from ? sum : sum + daysBetween(from, p.to!) + 1
    }, 0)
    if (before + daysBetween(last.from, day) + 1 > LIMIT_DAYS) return addDays(day, -1)
  }
  return full
}

export interface LimitRow {
  worker_id: string
  client: string
  limit: string
  /** Pracuje dziś albo zacznie później */
  open: boolean
  /** Zaplanowany koniec wypada po limicie albo limit już minął */
  exceeded: boolean
  soon: boolean
}

export const LIMIT_SOON_DAYS = 30

/** Zamówienia i skierowania całej firmy: przepisy patrzą na firmę, a nie na nazwę agencji. */
export const legal = (d: Pick<AgencyData, 'orders' | 'placements' | 'rest'>) => ({
  orders: [...d.orders, ...(d.rest?.orders ?? [])] as LegalOrder[],
  placements: [...d.placements, ...(d.rest?.placements ?? [])],
})

export function limits(placements: Placement[], orders: LegalOrder[], today: string): LimitRow[] {
  const byId = new Map(orders.map(o => [o.id, o]))
  const groups = new Map<string, { worker_id: string; client: string; rows: Placement[] }>()
  for (const p of placements) {
    const o = byId.get(p.order_id)
    if (!o || o.service !== 'temp') continue
    const k = `${p.worker_id}|${clientKey(o)}`
    const g = groups.get(k) ?? { worker_id: p.worker_id, client: o.client_name, rows: [] }
    g.rows.push(p)
    groups.set(k, g)
  }
  return [...groups.values()]
    .map(g => {
      const limit = limitDate(g.rows)!
      const open = g.rows.some(p => !p.end_date || p.end_date >= today)
      const end = g.rows.some(p => !p.end_date)
        ? null
        : g.rows
            .map(p => p.end_date!)
            .sort()
            .at(-1)!
      const exceeded = open && (limit < today || (end !== null && end > limit))
      return {
        worker_id: g.worker_id,
        client: g.client,
        limit,
        open,
        exceeded,
        soon: open && !exceeded && end === null && daysBetween(today, limit) <= LIMIT_SOON_DAYS,
      }
    })
    .sort((a, b) => a.limit.localeCompare(b.limit))
}

// Informacja roczna dla marszałka

export interface YearReport {
  year: number
  due: string
  /** none – agencja nie działała w tym roku; todo / overdue / done */
  state: 'none' | 'todo' | 'overdue' | 'done'
  people: number
  foreigners: number
  clients: number
}

/** Informacja za poprzedni rok (termin 31 stycznia) z liczbami z przydziałów. */
export function yearReport(
  s: AgencySettings,
  placements: Placement[],
  orders: LegalOrder[],
  workers: Pick<AgencyWorker, 'id' | 'citizenship'>[],
  today: string,
): YearReport {
  const year = Number(today.slice(0, 4)) - 1
  // Ludzie pracujący u nas nie są skierowani do innej firmy
  const own = new Set(orders.filter(o => o.service === 'own').map(o => o.id))
  const inYear = placements.filter(
    p => !own.has(p.order_id) && p.start_date <= `${year}-12-31` && (!p.end_date || p.end_date >= `${year}-01-01`),
  )
  const ids = new Set(inYear.map(p => p.worker_id))
  const byId = new Map(orders.map(o => [o.id, o]))
  const clients = new Set(inYear.flatMap(p => (byId.has(p.order_id) ? [clientKey(byId.get(p.order_id)!)] : [])))
  const due = `${year + 1}-01-31`
  return {
    year,
    due,
    state:
      !s.kraz_date || Number(s.kraz_date.slice(0, 4)) > year
        ? 'none'
        : (s.report_year ?? 0) >= year
          ? 'done'
          : due < today
            ? 'overdue'
            : 'todo',
    people: ids.size,
    foreigners: workers.filter(w => ids.has(w.id) && w.citizenship && w.citizenship !== 'UA').length,
    clients: clients.size,
  }
}

// Dokumenty

export interface WorkerIssue {
  text: string
  /** false – bez tego osoba nie powinna zacząć pracy; true – trzeba załatwić, ale można pracować */
  soft: boolean
}

/** Czego brakuje albo co się kończy w dokumentach osoby. */
export function workerIssues(w: AgencyWorker, today: string): WorkerIssue[] {
  const out: WorkerIssue[] = []
  const add = (text: string, soft = false) => out.push({ text, soft })
  const until = (d: string | null, what: string) => {
    if (d && d < today) add(`${what}: minął ${plDate(d)}`)
    else if (d && daysBetween(today, d) <= 30) add(`${what}: do ${plDate(d)}`, true)
  }
  if (!w.contract_sign_status) add('brak umowy')
  else if (w.contract_sign_status === 'to_sign') add('umowa do podpisu')
  else if (w.contract_sign_status === 'signed') add('umowa bez skanu', true)
  until(w.contract_end, 'koniec umowy')
  if (!w.citizenship) add('brak obywatelstwa')
  if (needsLegalization({ citizenship: w.citizenship })) {
    if (!w.stay_basis) add('brak podstawy pobytu')
    if (!w.work_basis && stayByKey(w.stay_basis)?.access !== 'free') add('brak podstawy pracy')
    until(w.stay_valid_until, 'koniec pobytu')
    until(w.work_valid_until, 'koniec prawa do pracy')
  }
  if (!w.medical_exam_valid_until) add('brak daty badań')
  else until(w.medical_exam_valid_until, 'badania lekarskie')
  return out
}

export const workerProblems = (w: AgencyWorker, today: string): string[] => workerIssues(w, today).map(i => i.text)

/** Czego brakuje w zamówieniu przed skierowaniem ludzi. */
export function orderMissing(o: Order): string[] {
  const out: string[] = []
  if (!o.client_nip && o.service !== 'own') out.push('NIP firmy')
  if (!o.city) out.push('miejsce pracy')
  if (!o.start_date) out.push('data rozpoczęcia')
  if (o.service === 'temp') {
    if (o.worker_rate === null) out.push('stawka pracownika')
    if (!o.terms_on) out.push('data pisemnych uzgodnień z firmą')
  }
  return out
}

/** Kandydat bez zatrudnienia i bez zmian od roku: dane trzeba usunąć albo odnowić zgodę. */
export const isStale = (c: Pick<Candidate, 'stage' | 'updated_at'>, today: string) =>
  c.stage !== 'hired' && c.updated_at.slice(0, 10) < addMonths(today, -12)

/** „Jan Maria Kowalski” → imię „Jan Maria”, nazwisko „Kowalski”. Użytkownik może to poprawić w oknie. */
export function splitName(name: string): { first_name: string; last_name: string } {
  const parts = name.trim().split(/\s+/)
  return {
    first_name: parts.slice(0, -1).join(' ') || parts[0] || '',
    last_name: parts.length > 1 ? parts.at(-1)! : '',
  }
}

/** Składki pracodawcy przy zleceniu z pełnym ZUS: 9,76 + 6,50 + 1,67 + 2,45 + 0,10. */
export const EMPLOYER_PCT = 20.48

export interface HourCost {
  worker: number
  employer: number
  extra: number
  /** Pełny koszt godziny agencji */
  total: number
  /** Zostaje agencji z godziny (null przy pracy u nas albo bez stawki dla firmy) */
  left: number | null
  /** Udział w stawce dla firmy, % */
  margin: number | null
}

/** Pełny koszt jednej godziny: stawka, składki pracodawcy i dopłaty; null bez stawki pracownika. */
export function hourCost(
  o: Pick<Order, 'client_rate' | 'worker_rate' | 'employer_pct' | 'extra_cost'>,
): HourCost | null {
  if (o.worker_rate === null) return null
  const employer = round2((o.worker_rate * (o.employer_pct ?? EMPLOYER_PCT)) / 100)
  const extra = o.extra_cost ?? 0
  const total = round2(o.worker_rate + employer + extra)
  const left = o.client_rate === null ? null : round2(o.client_rate - total)
  return {
    worker: o.worker_rate,
    employer,
    extra,
    total,
    left,
    margin: left === null || !o.client_rate ? null : Math.round((left / o.client_rate) * 1000) / 10,
  }
}

// Kierowanie do pracy i tablica „Gdzie kto pracuje”

const overlaps = (a: Period, b: Period) =>
  (!b.end_date || a.start_date <= b.end_date) && (!a.end_date || b.start_date <= a.end_date)

/** Inne skierowania tej osoby w tym samym czasie. */
export const clashes = (placements: Placement[], workerId: string, p: Period, exceptId?: string) =>
  placements.filter(x => x.worker_id === workerId && x.id !== exceptId && overlaps(p, x))

/** Skierowanie, które trzeba skrócić przy przenosinach: zaczęło się wcześniej i trwa w dniu startu nowego. */
export const placementToEnd = (placements: Placement[], workerId: string, start: string) =>
  placements.find(x => x.worker_id === workerId && x.start_date < start && (!x.end_date || x.end_date >= start)) ?? null

/** Na co uważać, zanim osoba zacznie pracę w tym zamówieniu. Nic z tej listy nie blokuje zapisu. */
export function placementWarnings(w: AgencyWorker, o: Order, p: Period, d: AgencyData, today: string): string[] {
  const out = workerIssues(w, today)
    .filter(i => !i.soft)
    .map(i => i.text)
  // Praca bez daty końca: ostrzegamy tylko o tym, co kończy się w pierwszych 30 dniach
  const horizon = p.end_date ?? addDays(p.start_date, 30)
  const until = (day: string | null, what: string) => {
    if (day && day >= today && horizon > day) out.push(`${what} tylko do ${plDate(day)}`)
  }
  until(w.contract_end, 'umowa')
  until(w.medical_exam_valid_until, 'badania')
  const foreign = needsLegalization({ citizenship: w.citizenship })
  if (foreign) {
    until(w.stay_valid_until, 'pobyt')
    until(w.work_valid_until, 'prawo do pracy')
  }
  const before = d.placements.filter(x => x.worker_id === w.id)
  if (o.service === 'temp') {
    // Limit liczy cała firma, więc także skierowania z jej pozostałych agencji
    const all = legal(d)
    const same = all.placements.filter(x => {
      if (x.worker_id !== w.id) return false
      const other = all.orders.find(y => y.id === x.order_id)
      return other?.service === 'temp' && clientKey(other) === clientKey(o)
    })
    // Przenosiny kończą poprzednie skierowanie dzień wcześniej, więc okresy się nie nakładają
    const limit = limitDate([...same.filter(x => x.start_date < p.start_date), p])
    if (limit && horizon > limit)
      out.push(`w tej firmie może pracować najpóźniej do ${plDate(limit)} (limit 18 miesięcy)`)
  }
  const last = before.length ? before.reduce((a, b) => (a.start_date > b.start_date ? a : b)) : null
  const prev = last && d.orders.find(x => x.id === last.order_id)
  if (prev && prev.id !== o.id) {
    const changes = [
      clientKey(prev) !== clientKey(o) && 'firma',
      prev.job.trim().toLowerCase() !== o.job.trim().toLowerCase() && 'stanowisko',
      (prev.city ?? '').trim().toLowerCase() !== (o.city ?? '').trim().toLowerCase() && 'miejsce',
    ].filter(Boolean)
    if (changes.length)
      out.push(`zmienia się ${changes.join(', ')}: sprawdź umowę${foreign ? ' i zezwolenie na pracę' : ''}`)
  }
  const change = prev && projectChange(d, prev, o)
  if (change) out.push(change)
  const taken = d.placements.filter(x => x.order_id === o.id && x.worker_id !== w.id && overlaps(p, x)).length
  if (taken >= o.headcount) out.push(`zamówienie jest na ${o.headcount} os., a miejsca są już zajęte`)
  return out
}

/** Osoby agencji: zatrudnieni kandydaci i wszyscy skierowani do pracy (reszta pracowników jest tylko w Kadrach). */
export function agencyPeople(d: Pick<AgencyData, 'placements' | 'candidates' | 'workers'>): AgencyWorker[] {
  const ids = new Set([
    ...d.placements.map(p => p.worker_id),
    ...d.candidates.flatMap(c => (c.worker_id ? [c.worker_id] : [])),
  ])
  return d.workers.filter(w => ids.has(w.id))
}

export const SOON_FREE_DAYS = 14
export type BoardState = 'working' | 'planned' | 'ready' | 'not_ready'
export interface BoardRow {
  worker: AgencyWorker
  state: BoardState
  /** Pracuje i nie ma nic zaplanowanego po końcu, który wypada w ciągu 14 dni */
  soon: boolean
  /** Ostatni dzień obecnej pracy (null = bez końca albo nie pracuje) */
  until: string | null
  /** Czego brakuje, żeby osoba mogła pracować */
  missing: string[]
  /** Tydzień po tygodniu: skierowanie z największą liczbą dni w tygodniu */
  weeks: (Placement | null)[]
}
export interface Board {
  /** Poniedziałki kolejnych tygodni */
  weeks: string[]
  rows: BoardRow[]
  /** Wolne miejsca w otwartych zamówieniach */
  openings: { order: Order; free: number }[]
}

export function monday(day: string): string {
  const wd = (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7
  return addDays(day, -wd)
}

/** Kto gdzie pracuje w kolejnych tygodniach, kto jest wolny i ile miejsc czeka na ludzi. */
export function board(d: AgencyData, today: string, count = 8): Board {
  const weeks = Array.from({ length: count }, (_, i) => addDays(monday(today), i * 7))
  const rows = agencyPeople(d)
    .filter(w => w.active)
    .map((worker): BoardRow => {
      const mine = d.placements
        .filter(p => p.worker_id === worker.id)
        .sort((a, b) => a.start_date.localeCompare(b.start_date))
      const now = mine.find(p => p.start_date <= today && (!p.end_date || p.end_date >= today))
      const next = mine.find(p => p.start_date > today)
      const missing = workerIssues(worker, today)
        .filter(i => !i.soft)
        .map(i => i.text)
      const days = (p: Placement, w: string) => {
        const from = p.start_date > w ? p.start_date : w
        const last = addDays(w, 6)
        const to = p.end_date && p.end_date < last ? p.end_date : last
        return daysBetween(from, to) + 1
      }
      return {
        worker,
        state: now ? 'working' : next ? 'planned' : missing.length ? 'not_ready' : 'ready',
        soon: !!now?.end_date && !next && daysBetween(today, now.end_date) <= SOON_FREE_DAYS,
        until: now?.end_date ?? null,
        missing,
        weeks: weeks.map(w => {
          const best = mine.map(p => ({ p, n: days(p, w) })).sort((a, b) => b.n - a.n)[0]
          return best && best.n > 0 ? best.p : null
        }),
      }
    })
  const openings = d.orders
    .filter(o => takesWorkers(o) && (o.status === 'new' || o.status === 'active'))
    .map(order => ({
      order,
      free:
        order.headcount -
        d.placements.filter(p => p.order_id === order.id && (!p.end_date || p.end_date >= today)).length,
    }))
    .filter(x => x.free > 0)
  return { weeks, rows, openings }
}

// Przypomnienia

export interface AgencyReminder {
  key: string
  title: string
  body: string
}

export function agencyReminders(
  d: { settings: AgencySettings; placements: Placement[]; orders: Order[]; workers: AgencyWorker[] },
  companyId: string,
  today: string,
): AgencyReminder[] {
  const out: AgencyReminder[] = []
  const name = (id: string) => {
    const w = d.workers.find(x => x.id === id)
    return w ? workerName(w) : 'Pracownik'
  }
  for (const l of limits(d.placements, d.orders, today)) {
    if (!l.open || !(l.soon || l.exceeded)) continue
    out.push({
      key: `agency:limit:${companyId}:${l.worker_id}:${l.limit}:${l.exceeded ? 'over' : 'soon'}`,
      title: `Limit 18 miesięcy: ${name(l.worker_id)}`,
      body: l.exceeded
        ? `Praca w firmie ${l.client} wychodzi poza limit. Ostatni możliwy dzień: ${plDate(l.limit)}.`
        : `W firmie ${l.client} może pracować najpóźniej do ${plDate(l.limit)}.`,
    })
  }
  const r = yearReport(d.settings, d.placements, d.orders, d.workers, today)
  // Dzwonek od 10 stycznia i jeszcze raz przez miesiąc po terminie
  if (
    (r.state === 'todo' && today >= `${r.year + 1}-01-10`) ||
    (r.state === 'overdue' && today <= `${r.year + 1}-02-28`)
  )
    out.push({
      key: `agency:report:${companyId}:${r.year}:${r.state}`,
      title:
        r.state === 'todo'
          ? `Informacja o działalności agencji do ${plDate(r.due)}`
          : 'Minął termin informacji o agencji',
      body: `Złóż elektronicznie informację za ${r.year} rok do marszałka województwa, a potem kliknij „Złożone”.`,
    })
  return out
}
