import { REMINDER_TIERS, dueTier, type ReminderTier } from '@/lib/hr/documents/tiers'
import {
  AGENCY_RULES,
  FEES,
  GOLDEN_RULES,
  STAROSTA_RULES,
  WAGE_RULES,
  NO_STATEMENT_NOTES,
  SCHENGEN_SHORT_STAY,
  STAY_TYPES,
  VISA_FREE_PERMIT_BAN,
  WORK_BASES,
  countryByCode,
  stayByKey,
  type SourceId,
  type StayType,
  type WorkBasisKey,
  type WorkKind,
} from './data'

/**
 * Przewodnik „Legalizacja pobytu”: z obywatelstwa, tytułu pobytowego i rodzaju pracy wylicza
 * podstawę zatrudnienia, procedurę i ostrzeżenia. Treści i listy są w data.ts.
 */
export interface AssessInput {
  country: string
  stay: string
  work: WorkKind
  kartaPolaka?: boolean
  /** Dla Gruzji/Kolumbii/Wenezueli w ruchu bezwizowym: praca na zezwoleniu zaczęta przed wejściem w życie zakazu. */
  startedBeforeBan?: boolean
  /** Dzień, na który oceniamy (RRRR-MM-DD). Domyślnie dziś. */
  today?: string
}

export type Verdict = 'ok' | 'basis' | 'check' | 'blocked'

export interface WorkOption {
  basis: WorkBasisKey
  recommended: boolean
  note?: string
  blocked?: string
}

export interface InfoSection {
  key: 'path' | 'wage' | 'starosta' | 'agency'
  title: string
  items: string[]
}

export interface Assessment {
  verdict: Verdict
  headline: string
  stay: StayType | null
  options: WorkOption[]
  warnings: string[]
  rules: string[]
  /** Rekomendacja dla obywatelstwa, wynagrodzenie, starosta, KRAZ – zależnie od wyniku. */
  sections: InfoSection[]
  sources: SourceId[]
}

/**
 * „Jak zatrudnić obywatela tego państwa”: rekomendowana droga od pobytu do pracy, zanim jeszcze
 * znamy dokumenty osoby (i gdy osoba nie ma legalnego pobytu).
 */
export function hiringPath(countryCode: string): InfoSection | null {
  const c = countryByCode(countryCode)
  if (!c) return null
  const title = `Jak zatrudnić: ${c.name}`
  if (c.group === 'eu' || c.group === 'eea')
    return {
      key: 'path',
      title,
      items: [
        'Zatrudniasz jak obywatela Polski: ważny dowód osobisty albo paszport, umowa, ZUS, BHP i badania.',
        'Bez oświadczenia, bez zezwolenia na pracę i bez opłat.',
      ],
    }
  const kp =
    'Ma ważną Kartę Polaka? Przy legalnym pobycie na wizie (nie turystycznej i nie w celu odwiedzin), karcie pobytu albo w ruchu bezwizowym pracuje bez oświadczenia i zezwolenia. Sama Karta Polaka nie daje pobytu.'
  const longTerm =
    'Na dłużej: cudzoziemiec składa do wojewody właściwego dla miejsca pobytu wniosek o pobyt czasowy i pracę (karta pobytu); praca na warunkach z decyzji.'
  const visaFree = c.visaFree === true
  const stayLine = visaFree
    ? `Pobyt: paszport ${['UA', 'MD', 'GE'].includes(c.code) ? 'biometryczny ' : ''}wystarczy do wjazdu w ruchu bezwizowym (maks. 90 dni w 180, licz w kalkulatorze). Na dłużej: wiza D albo karta pobytu.`
    : c.visaFree === false
      ? `Pobyt: obywatel tego państwa nie ma ruchu bezwizowego. Potrzebna wiza (najlepiej w celu pracy, wydawana przez konsulat na podstawie wpisu oświadczenia albo zezwolenia na pracę) albo karta pobytu. Sam paszport nie wystarczy.`
      : 'Pobyt: sprawdź, czy obywatel tego państwa ma ruch bezwizowy w Schengen (rozporządzenie 2018/1806, zał. II). Jeśli nie – potrzebna wiza w celu pracy albo karta pobytu.'

  if (c.code === 'UA')
    return {
      key: 'path',
      title,
      items: [
        'Pobyt: PESEL ze statusem UKR (ochrona czasowa do 4.03.2027 r.), karta CUKR, paszport biometryczny w ruchu bezwizowym (90/180), wiza albo karta pobytu.',
        'Praca: powiadomienie do PUP przez praca.gov.pl w ciągu 7 dni od rozpoczęcia pracy, bez opłaty (status UKR, a w okresie przejściowym także inny legalny pobyt).',
        'Karta CUKR, pobyt stały, rezydent UE: praca bez powiadomienia i bez zezwolenia.',
        'Praca sezonowa: zezwolenie sezonowe od starosty. Funkcja w zarządzie / delegowanie: zezwolenie od wojewody.',
        kp,
      ],
    }
  if (c.group === 'statement')
    return {
      key: 'path',
      title,
      items: [
        stayLine,
        `Praca: oświadczenie o powierzeniu pracy u starosty (PUP) – ${FEES.statement} zł, do 24 miesięcy, praca po wpisie do ewidencji. Wynagrodzenie co najmniej płaca minimalna.`,
        c.visaFree
          ? 'Osoba jest już w Polsce w ruchu bezwizowym: złóż oświadczenie i po wpisie dopuść do pracy, pilnując limitu 90/180; przed jego końcem potrzebna wiza albo wniosek o pobyt czasowy i pracę.'
          : 'Osoba jest jeszcze za granicą: 1) pracodawca składa oświadczenie, 2) po wpisie cudzoziemiec dostaje w konsulacie wizę w celu pracy, 3) przyjeżdża i zaczyna pracę (informacja do starosty w 7 dni).',
        'Praca sezonowa: zezwolenie na pracę sezonową od starosty (nie oświadczenie). Funkcja w zarządzie / delegowanie: zezwolenie od wojewody.',
        longTerm,
        kp,
      ],
    }
  const ban = VISA_FREE_PERMIT_BAN.countries.includes(c.code)
  return {
    key: 'path',
    title,
    items: [
      ban
        ? 'Pobyt: ruch bezwizowy (paszport biometryczny) jest, ale od 22.08.2026 r. w ruchu bezwizowym nie można pracować na zezwoleniu na pracę. Do pracy potrzebna wiza w celu pracy albo karta pobytu.'
        : stayLine,
      `Praca: zezwolenie na pracę od wojewody właściwego według siedziby pracodawcy (${FEES.permitUpTo3m} zł do 3 miesięcy, ${FEES.permitOver3m} zł powyżej). Oświadczenie nie jest dostępne dla tego państwa.`,
      'Osoba jest jeszcze za granicą: 1) pracodawca uzyskuje zezwolenie na pracę, 2) cudzoziemiec dostaje w konsulacie wizę w celu pracy, 3) przyjeżdża i zaczyna pracę zgodnie z zezwoleniem.',
      'Praca sezonowa: zezwolenie sezonowe od starosty. Funkcja w zarządzie: zezwolenie „funkcja”. Delegowanie przez firmę zagraniczną: zezwolenie „delegowanie”.',
      longTerm,
      ...(NO_STATEMENT_NOTES[c.code] ? [NO_STATEMENT_NOTES[c.code]] : []),
      kp,
    ],
  }
}

const isBanCountry = (c: string) => VISA_FREE_PERMIT_BAN.countries.includes(c)

/** Tytuły pobytowe do wyboru dla danego państwa. */
export function staysFor(countryCode: string): StayType[] {
  const c = countryByCode(countryCode)
  if (!c) return []
  if (c.group === 'eu' || c.group === 'eea') return STAY_TYPES.filter(s => s.key === 'eu')
  return STAY_TYPES.filter(
    s =>
      s.key !== 'eu' &&
      (!s.onlyCountries || s.onlyCountries.includes(c.code)) &&
      (!s.visaFreeOnly || c.visaFree !== false),
  )
}

const PERMIT_BASES: WorkBasisKey[] = ['permit', 'permit_function', 'permit_posting']

export function assess(input: AssessInput): Assessment {
  const today = input.today ?? new Date().toISOString().slice(0, 10)
  const country = countryByCode(input.country)
  const stay = stayByKey(input.stay)
  const warnings: string[] = []
  const sources = new Set<SourceId>()
  const add = (...ids: SourceId[]) => ids.forEach(id => sources.add(id))
  const done = (verdict: Verdict, headline: string, options: WorkOption[]): Assessment => {
    stay?.sources.forEach(s => sources.add(s))
    for (const o of options) WORK_BASES[o.basis].sources.forEach(s => sources.add(s))
    const usable = options.filter(o => !o.blocked)
    const sections: InfoSection[] = []
    const path = country ? hiringPath(country.code) : null
    // rekomendacja na górze, gdy dziś nie można zatrudnić; inaczej na dole jako ściąga
    if (path && verdict === 'blocked') sections.push(path)
    if (verdict !== 'blocked') {
      sections.push({ key: 'wage', title: 'Wynagrodzenie: obowiązkowe minimum', items: WAGE_RULES })
      add('rozp-placa-minimalna')
    }
    if (usable.some(o => o.basis === 'statement' || o.basis === 'permit_seasonal'))
      sections.push({ key: 'starosta', title: 'Rozliczenie ze starostą (PUP)', items: STAROSTA_RULES })
    if (input.work === 'agency') {
      sections.push({ key: 'agency', title: 'Agencja pracy tymczasowej: KRAZ i obowiązki', items: AGENCY_RULES })
      add('ustawa-agencje', 'ustawa-tymczasowi')
    }
    if (path && verdict !== 'blocked') sections.push(path)
    return { verdict, headline, stay, options, warnings, rules: GOLDEN_RULES, sections, sources: [...sources] }
  }

  if (!country || !stay) return done('check', 'Wybierz obywatelstwo i tytuł pobytowy.', [])

  // UE / EOG / Szwajcaria
  if (country.group === 'eu' || country.group === 'eea') {
    warnings.push(
      'Schengen to granice i krótki pobyt; obywatel UE pracuje bez zezwolenia z racji prawa UE, nie z racji Schengen.',
    )
    return done('ok', `${country.name}: praca bez zezwolenia i bez oświadczenia.`, [
      { basis: 'free_movement', recommended: true },
    ])
  }

  if (stay.access === 'none') {
    return done(
      'blocked',
      'Brak legalnego pobytu: nie dopuszczaj do pracy, dopóki nie będzie legalnego pobytu. Niżej: jak zatrudnić zgodnie z prawem.',
      [],
    )
  }
  if (stay.access === 'nowork') {
    if (input.kartaPolaka)
      warnings.push(
        'Karta Polaka nie pomoże: zwalnia z oświadczenia/zezwolenia tylko przy pobycie, który pozwala na pracę.',
      )
    return done(
      'blocked',
      'Pobyt legalny, ale przy tej wizie nie wolno pracować (także z Kartą Polaka, oświadczeniem czy zezwoleniem). Potrzebna inna podstawa pobytu.',
      [],
    )
  }

  const work = input.work
  if (work === 'agency') {
    warnings.push(
      'Praca tymczasowa: agencja jest pracodawcą i sprawdza pobyt oraz podstawę pracy. Agencja musi mieć wpis do KRAZ (cudzoziemców na oświadczeniu/zezwoleniu – co do zasady 2 lata po wpisie). Legalizacja musi odpowiadać rzeczywistemu projektowi i pracodawcy użytkownikowi; zmiana użytkownika/projektu = ponowna kontrola legalizacyjna.',
    )
    add('ustawa-tymczasowi')
  }

  // Tytuły dające dostęp do rynku pracy bez zezwolenia
  if (stay.access === 'free') {
    return done('ok', `${stay.label}: praca bez zezwolenia na pracę (zwolnienie ustawowe).`, [
      { basis: 'exempt', recommended: true },
    ])
  }
  if (stay.access === 'own') {
    warnings.push(
      'Sprawdź, czy pracodawca, stanowisko i wynagrodzenie zgadzają się z decyzją wojewody właściwego (dla miejsca pobytu cudzoziemca). Inaczej potrzebna zmiana zezwolenia albo nowy wniosek.',
    )
    return done('ok', `${stay.label}: praca na warunkach z decyzji wojewody właściwego.`, [
      { basis: 'single_permit', recommended: true },
    ])
  }

  if (stay.key === 'other_schengen') {
    warnings.push(
      'Karta pobytu innego państwa Schengen pozwala najwyżej na krótki pobyt w Polsce (90/180) i sama nie daje prawa do pracy.',
    )
  }
  if (stay.key === 'visa_free' || stay.key === 'visa_c' || stay.key === 'other_schengen') {
    warnings.push(
      `Pilnuj limitu ${SCHENGEN_SHORT_STAY.maxDays} dni w każdym ${SCHENGEN_SHORT_STAY.windowDays}-dniowym okresie (kalkulator 90/180 poniżej). Po jego przekroczeniu pobyt jest nielegalny, a z nim praca.`,
    )
  }
  if (NO_STATEMENT_NOTES[country.code]) warnings.push(NO_STATEMENT_NOTES[country.code])

  // Możliwe podstawy pracy
  const options: WorkOption[] = []
  // Karta Polaka zwalnia tylko przy pobycie z art. 3 ust. 3 ustawy (wiza nieturystyczna, pobyt czasowy, art. 108, ruch bezwizowy…)
  const visaStay = stay.key === 'visa_c' || stay.key === 'visa_d'
  if (input.kartaPolaka) {
    options.push({
      basis: 'karta_polaka',
      recommended: true,
      note: visaStay
        ? 'Zwolnienie działa tylko, gdy wiza NIE jest turystyczna (01) ani w celu odwiedzin (02). Sprawdź kod celu na naklejce wizowej; przy wizie turystycznej potrzebna najpierw inna podstawa pobytu.'
        : 'Ważna Karta Polaka zwalnia z oświadczenia i zezwolenia tylko przy tym legalnym pobycie; sama nie daje prawa pobytu. Pobyt sprawdzamy osobno.',
    })
    warnings.push(
      'Karta Polaka nie jest tytułem pobytowym ani zezwoleniem na pracę. Zwalnia z oświadczenia/zezwolenia wyłącznie osobę, która przebywa legalnie na podstawie z art. 3 ust. 3 ustawy (art. 3 ust. 5 pkt 1).',
    )
  }
  const statementOk = country.group === 'statement'

  if (work === 'seasonal') {
    options.push({ basis: 'permit_seasonal', recommended: !input.kartaPolaka })
  } else if (work === 'function') {
    options.push({ basis: 'permit_function', recommended: !input.kartaPolaka })
  } else if (work === 'posting') {
    options.push({ basis: 'permit_posting', recommended: !input.kartaPolaka })
  } else {
    if (country.code === 'UA') {
      const ukr = stay.key === 'ukr'
      options.push({
        basis: 'notification_ua',
        recommended: !input.kartaPolaka,
        note: ukr
          ? 'Beneficjent ochrony czasowej: powiadomienie w ciągu 7 dni od rozpoczęcia pracy, bez opłaty.'
          : 'W okresie przejściowym z ustawy także legalnie przebywający obywatele Ukrainy (bez statusu UKR) mogą pracować na powiadomieniu.',
      })
    }
    if (statementOk) {
      options.push({
        basis: 'statement',
        recommended: !input.kartaPolaka && country.code !== 'UA',
        note: 'Do 24 miesięcy; nie dla pracy sezonowej.',
      })
    }
    options.push({ basis: 'permit', recommended: !input.kartaPolaka && !statementOk })
  }

  // Dz.U. 2026 poz. 1072: Gruzja, Kolumbia, Wenezuela w ruchu bezwizowym
  let banned = false
  if (stay.key === 'visa_free' && isBanCountry(country.code) && today >= VISA_FREE_PERMIT_BAN.from) {
    add(VISA_FREE_PERMIT_BAN.source)
    const plFrom = VISA_FREE_PERMIT_BAN.from.split('-').reverse().join('.')
    for (const o of options) {
      if (!PERMIT_BASES.includes(o.basis)) continue
      if (input.startedBeforeBan) {
        o.note = `Przepis przejściowy (§ 2 rozporządzenia): praca zaczęta przed ${plFrom} r. może trwać na dotychczasowych zasadach do upływu okresu pobytu w ruchu bezwizowym. Nowej pracy na zezwoleniu w tym pobycie już nie.`
      } else {
        o.blocked = `Od ${plFrom} r. obywatel tego państwa w ruchu bezwizowym nie może pracować na zezwoleniu na pracę (Dz.U. 2026 poz. 1072). Potrzebny inny tytuł pobytowy, np. wiza albo karta pobytu.`
        o.recommended = false
        banned = true
      }
    }
    if (options.some(o => o.basis === 'permit_seasonal')) {
      warnings.push(
        'Rozporządzenie 1072 dotyczy pracy na zezwoleniu na pracę w ruchu bezwizowym. Zanim oprzesz pracę sezonową na pobycie bezwizowym obywatela tego państwa, potwierdź podstawę w urzędzie.',
      )
    }
  }

  const usable = options.filter(o => !o.blocked)
  if (usable.length === 0) {
    return done(
      'blocked',
      banned ? 'W ruchu bezwizowym ta osoba nie może pracować na zezwoleniu na pracę.' : 'Brak podstawy do pracy.',
      options,
    )
  }
  if (!usable.some(o => o.recommended)) usable[0].recommended = true

  const main = WORK_BASES[usable.find(o => o.recommended)!.basis]
  if (stay.key === 'pending') {
    return done(
      'check',
      `Czeka na decyzję wojewody: pobyt legalny do decyzji. Do pracy: ${main.short.toLowerCase()} albo kontynuacja u tego samego pracodawcy na dotychczasowych warunkach (gdy wniosek dotyczy pobytu i pracy).`,
      options,
    )
  }
  if (stay.access === 'check') {
    return done(
      'check',
      `${stay.label}: sprawdź w decyzji wojewody dostęp do rynku pracy. Jeśli go nie ma: ${main.short.toLowerCase()}.`,
      options,
    )
  }
  const free = usable[0].basis === 'karta_polaka'
  if (free && visaStay) {
    return done(
      'check',
      `Karta Polaka + wiza: bez oświadczenia i zezwolenia tylko, gdy wiza nie jest turystyczna ani w celu odwiedzin. Inaczej przy tej wizie pracy nie ma – potrzebna inna podstawa pobytu.`,
      options,
    )
  }
  return done(
    free ? 'ok' : 'basis',
    free
      ? 'Praca bez oświadczenia i zezwolenia (Karta Polaka), bo pobyt pozwala na pracę. Zachowaj kopię Karty i dokumentu pobytu.'
      : `Pobyt legalny, do pracy potrzebne: ${main.short.toLowerCase()}.`,
    options,
  )
}

// Kalkulator 90/180

export interface StayPeriod {
  entry: string
  /** Pusta = osoba nadal jest w strefie Schengen. */
  exit?: string | null
}

const DAY = 86_400_000
const toMs = (d: string) => Date.parse(d + 'T12:00:00Z')
const toDate = (ms: number) => new Date(ms).toISOString().slice(0, 10)
export const addDays = (d: string, n: number) => toDate(toMs(d) + n * DAY)

/** Dni pobytu w oknie 180 dni kończącym się w `on` (włącznie). Wjazd i wyjazd liczą się jako dni pobytu. */
export function daysUsed(periods: StayPeriod[], on: string): number {
  const winStart = toMs(addDays(on, -(SCHENGEN_SHORT_STAY.windowDays - 1)))
  const winEnd = toMs(on)
  const days = new Set<number>()
  for (const p of periods) {
    if (!p.entry) continue
    const s = Math.max(toMs(p.entry), winStart)
    const e = Math.min(p.exit ? toMs(p.exit) : winEnd, winEnd)
    for (let t = s; t <= e; t += DAY) days.add(t)
  }
  return days.size
}

export interface ShortStayResult {
  used: number
  left: number
  overstay: boolean
  /** Ostatni dzień legalnego pobytu, gdy osoba jest w Polsce/Schengen i zostaje bez przerwy. */
  lastLegalDay: string | null
}

export function shortStay(periods: StayPeriod[], on: string): ShortStayResult {
  const valid = periods.filter(p => p.entry && (!p.exit || p.exit >= p.entry))
  const used = daysUsed(valid, on)
  const max = SCHENGEN_SHORT_STAY.maxDays
  const inside = valid.some(p => p.entry <= on && (!p.exit || p.exit >= on))
  let lastLegalDay: string | null = null
  if (inside && used <= max) {
    // przedłużamy bieżący pobyt dzień po dniu, aż limit zostałby przekroczony
    const open = valid.map(p => (p.entry <= on && (!p.exit || p.exit >= on) ? { entry: p.entry, exit: null } : p))
    let d = on
    for (let i = 0; i < SCHENGEN_SHORT_STAY.windowDays * 2; i++) {
      const next = addDays(d, 1)
      if (
        daysUsed(
          open.map(p => (p.exit ? p : { ...p, exit: next })),
          next,
        ) > max
      )
        break
      d = next
    }
    lastLegalDay = d
  }
  return { used, left: Math.max(0, max - used), overstay: used > max, lastLegalDay }
}

// Kartoteka pracownika: terminy dokumentów

export const LEGAL_REMINDER_DAYS = REMINDER_TIERS

export interface WithLegalization {
  id: string
  active: boolean
  citizenship?: string | null
  stay_basis?: string | null
  stay_valid_until?: string | null
  work_basis?: string | null
  work_valid_until?: string | null
}

export type LegalStatus = 'expired' | 'expiring' | 'ok' | 'missing' | 'none'

const daysBetween = (d: string, today: string) => Math.round((toMs(d) - toMs(today)) / DAY)

/** Cudzoziemiec spoza UE/EOG (tylko u nich pilnujemy legalizacji). */
export function needsLegalization(w: Pick<WithLegalization, 'citizenship'>) {
  const c = countryByCode(w.citizenship)
  return !!c && c.group !== 'eu' && c.group !== 'eea'
}

/** Najbliższy termin: koniec pobytu albo prawa do pracy. */
export function legalDeadline(w: WithLegalization): { date: string; what: 'pobyt' | 'praca' } | null {
  const list = [
    w.stay_valid_until ? { date: w.stay_valid_until, what: 'pobyt' as const } : null,
    w.work_valid_until ? { date: w.work_valid_until, what: 'praca' as const } : null,
  ].filter(Boolean) as { date: string; what: 'pobyt' | 'praca' }[]
  return list.sort((a, b) => a.date.localeCompare(b.date))[0] ?? null
}

export function legalStatus(
  w: WithLegalization,
  today: string,
): { status: LegalStatus; days: number | null; what?: 'pobyt' | 'praca'; date?: string } {
  if (!needsLegalization(w)) return { status: 'none', days: null }
  const stay = stayByKey(w.stay_basis)
  const dl = legalDeadline(w)
  if (!dl) {
    // bez dat: brak danych, chyba że status jest bezterminowy
    if (stay && (stay.key === 'permanent' || stay.key === 'ltr')) return { status: 'ok', days: null }
    return { status: 'missing', days: null }
  }
  const d = daysBetween(dl.date, today)
  if (d < 0) return { status: 'expired', days: d, what: dl.what, date: dl.date }
  if (d <= LEGAL_REMINDER_DAYS.month) return { status: 'expiring', days: d, what: dl.what, date: dl.date }
  return { status: 'ok', days: d, what: dl.what, date: dl.date }
}

const plDate = (d: string) => d.split('-').reverse().join('.')

export function legalText(s: ReturnType<typeof legalStatus>) {
  const what = s.what === 'praca' ? 'prawo do pracy' : 'pobyt'
  if (s.status === 'missing') return 'cudzoziemiec: uzupełnij daty pobytu i prawa do pracy'
  if (s.status === 'none' || !s.date) return s.status === 'ok' ? 'cudzoziemiec: pobyt bezterminowy' : ''
  if (s.status === 'expired') return `${what} skończył${s.what === 'praca' ? 'o' : ''} się ${plDate(s.date)}`
  if (s.status === 'expiring')
    return `${what} do ${plDate(s.date)} (${s.days === 0 ? 'dziś' : s.days === 1 ? 'jutro' : `za ${s.days} dni`})`
  return `${what} do ${plDate(s.date)}`
}

/** Aktywni cudzoziemcy z problemem: brak dat, wygasły albo kończący się w ciągu 30 dni dokument. */
export function legalAlerts<T extends WithLegalization>(workers: T[], today: string) {
  return workers
    .filter(w => w.active)
    .map(w => ({ worker: w, ...legalStatus(w, today) }))
    .filter(x => x.status === 'missing' || x.status === 'expired' || x.status === 'expiring')
    .sort((a, b) => (a.days ?? -9999) - (b.days ?? -9999))
}

export function dueLegalReminder(
  w: WithLegalization & {
    legal_reminder_month_sent_at?: string | null
    legal_reminder_2w_sent_at?: string | null
    legal_reminder_week_sent_at?: string | null
  },
  today: string,
): ReminderTier | null {
  if (!needsLegalization(w)) return null
  const dl = legalDeadline(w)
  if (!dl) return null
  return dueTier(daysBetween(dl.date, today), {
    month: w.legal_reminder_month_sent_at,
    two_weeks: w.legal_reminder_2w_sent_at,
    week: w.legal_reminder_week_sent_at,
  })
}

export function legalReminderMessage(w: WithLegalization & { first_name: string; last_name: string }, today: string) {
  const dl = legalDeadline(w)!
  const d = daysBetween(dl.date, today)
  const when = d === 0 ? 'dziś' : d === 1 ? 'jutro' : `za ${d} dni`
  const who = `${w.first_name} ${w.last_name}`
  const what = dl.what === 'praca' ? 'Prawo do pracy' : 'Legalny pobyt'
  const basis = dl.what === 'praca' ? WORK_BASES[w.work_basis as WorkBasisKey]?.short : stayByKey(w.stay_basis)?.label
  return {
    title: `${what} kończy się ${when}: ${who}`,
    body: `${what} cudzoziemca ${who}${basis ? ` (${basis})` : ''} kończy się ${plDate(dl.date)} (${when}). Bez ważnego pobytu i podstawy pracy nie można dopuścić go do pracy. Przygotuj przedłużenie lub nowy wniosek i wpisz nową datę w kartotece.`,
  }
}

export { FEES }
