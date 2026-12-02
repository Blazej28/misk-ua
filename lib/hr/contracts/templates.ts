import { amountToWords } from '@/lib/hr/attendance/words'

/**
 * Szablony treści umów (Kadry → Umowy → „Wygeneruj umowę z szablonu”).
 *
 * Treść to zwykły tekst z polami w podwójnych klamrach, np. {{pracownik}}, i prostymi znacznikami:
 *  - „# tekst”  – tytuł (wyśrodkowany, większy),
 *  - „## tekst” – nagłówek paragrafu (wyśrodkowany, pogrubiony),
 *  - „1. tekst” – punkt numerowany,
 *  - „> tekst”  – drobny druk (np. klauzula RODO),
 *  - „**tekst**” – pogrubienie w środku zdania,
 *  - „[PODPISY: lewy | prawy]” – miejsca na podpisy obu stron,
 *  - „[PODPIS: opis]” – jedno miejsce na podpis (np. pod zgodą RODO),
 *  - „[NOWA STRONA]” – podział strony.
 * Pole w formie {{męska/żeńska}} (np. {{zamieszkałym/zamieszkałą}}) wybiera formę według PESEL osoby.
 */

export type TemplateKind = 'civil_law' | 'employment_contract'
export const TEMPLATE_KINDS: TemplateKind[] = ['civil_law', 'employment_contract']
export const TEMPLATE_KIND_LABELS: Record<TemplateKind, string> = { civil_law: 'Umowa zlecenie', employment_contract: 'Umowa o pracę' }
/** Przedrostek numeru umowy: UZ 3/2026, UoP 1/2026. */
export const NUMBER_PREFIX: Record<TemplateKind, string> = { civil_law: 'UZ', employment_contract: 'UoP' }

export interface ContractTemplate {
  id: string // 'builtin:…' albo uuid szablonu firmy
  name: string
  kind: TemplateKind
  body: string
  builtin?: boolean
}

export const MAX_TEMPLATE_LENGTH = 30000

export type EmploymentKind = 'trial' | 'fixed' | 'indefinite'
export const EMPLOYMENT_KIND_LABELS: Record<EmploymentKind, string> = {
  trial: 'Na okres próbny',
  fixed: 'Na czas określony',
  indefinite: 'Na czas nieokreślony',
}

export interface ContractData {
  kind: TemplateKind
  number: string
  contract_date: string // YYYY-MM-DD
  place: string
  company: { name: string; address: string; nip: string | null; representative: string }
  worker: { first_name: string; last_name: string; address: string | null; pesel: string | null }
  start: string
  end: string | null // null = na czas nieokreślony
  // umowa zlecenie
  subject?: string
  /** null = minimalna stawka godzinowa z ustawy */
  hourly_rate?: number | null
  payment: 'cash' | 'transfer'
  payment_days?: number
  // umowa o pracę
  employment_kind?: EmploymentKind
  position?: string
  work_time?: string
  workplace?: string
  salary?: number | null
}

export const DEFAULT_SUBJECT = 'Prace ogólnobudowlane w dniach i godzinach dogodnych dla Zleceniobiorcy i według potrzeb Zleceniodawcy'
export const DEFAULT_WORK_TIME = 'pełny etat (1/1)'

/** Kobieta, gdy przedostatnia cyfra PESEL jest parzysta. Bez PESEL zakładamy formę męską. */
export const isFemale = (pesel: string | null | undefined) => !!pesel && /^\d{11}$/.test(pesel) && Number(pesel[9]) % 2 === 0

/** „ul. X 1, Miasto, 00-000” → „ul. X 1, 00-000 Miasto”. */
export function formatAddress(a: string | null | undefined) {
  const s = (a ?? '').replace(/\s+/g, ' ').trim()
  const m = s.match(/^(.*?),\s*([^,]+?),\s*(\d{2}-\d{3})$/)
  return m ? `${m[1]}, ${m[3]} ${m[2]}` : s
}

/**
 * Następny numer „UZ n/RRRR” (albo „UoP n/RRRR”) na podstawie numerów umów zapisanych w firmie.
 * Umowy o pracę liczą się tylko z przedrostkiem UoP, pozostałe numery to umowy zlecenia.
 */
export function nextContractNumber(existing: (string | null | undefined)[], year: number, kind: TemplateKind = 'civil_law') {
  let max = 0
  for (const n of existing) {
    const s = (n ?? '').trim()
    const isUop = /^uop\b/i.test(s)
    if (isUop !== (kind === 'employment_contract')) continue
    const m = s.match(/(\d+)\s*\/\s*(\d{4})\s*$/)
    if (m && Number(m[2]) === year) max = Math.max(max, Number(m[1]))
  }
  return `${NUMBER_PREFIX[kind]} ${max + 1}/${year}`
}

const pln = (v: number) => v.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/ /g, ' ')
/** 2026-12-01 → 01.12.2026 */
export const plDate = (iso: string | null | undefined) => (iso && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.split('-').reverse().join('.') : iso ?? '')

/** Miejsce na brakującą daną (do wpisania ręcznie); w podglądzie podświetlone. */
export const BLANK = '……………………'

/** Opis pól do wstawienia w treść (legenda w edytorze). */
export const TEMPLATE_FIELDS: { key: string; label: string; kinds?: TemplateKind[] }[] = [
  { key: 'numer umowy', label: 'Numer umowy' },
  { key: 'data zawarcia', label: 'Data zawarcia' },
  { key: 'miejscowość', label: 'Miejscowość' },
  { key: 'firma', label: 'Nazwa firmy' },
  { key: 'adres firmy', label: 'Adres firmy' },
  { key: 'NIP firmy', label: 'NIP firmy' },
  { key: 'reprezentant', label: 'Kto reprezentuje firmę' },
  { key: 'pracownik', label: 'Imię i nazwisko osoby' },
  { key: 'adres pracownika', label: 'Adres osoby' },
  { key: 'PESEL', label: 'PESEL osoby' },
  { key: 'od', label: 'Obowiązuje od' },
  { key: 'do', label: 'Obowiązuje do' },
  { key: 'okres umowy', label: 'Okres umowy (całe wyrażenie)' },
  { key: 'przedmiot umowy', label: 'Przedmiot umowy', kinds: ['civil_law'] },
  { key: 'stawka', label: 'Stawka za godzinę', kinds: ['civil_law'] },
  { key: 'dni wypłaty', label: 'Dni na wypłatę od rachunku', kinds: ['civil_law'] },
  { key: 'stanowisko', label: 'Stanowisko', kinds: ['employment_contract'] },
  { key: 'wymiar etatu', label: 'Wymiar czasu pracy', kinds: ['employment_contract'] },
  { key: 'miejsce pracy', label: 'Miejsce wykonywania pracy', kinds: ['employment_contract'] },
  { key: 'wynagrodzenie', label: 'Wynagrodzenie miesięczne', kinds: ['employment_contract'] },
  { key: 'data rozpoczęcia pracy', label: 'Dzień rozpoczęcia pracy', kinds: ['employment_contract'] },
  { key: 'sposób wypłaty', label: 'Sposób wypłaty' },
  { key: 'Panem/Panią', label: 'Forma zależna od płci (z PESEL)' },
]

/** Wartości pól dla konkretnej umowy (klucze jak w TEMPLATE_FIELDS). */
export function contractValues(d: ContractData): Record<string, string> {
  const who = `${d.worker.first_name} ${d.worker.last_name}`.trim()
  const start = plDate(d.start)
  const end = plDate(d.end)
  let period: string
  if (d.kind === 'employment_contract') {
    const k = d.employment_kind ?? (d.end ? 'fixed' : 'indefinite')
    period =
      k === 'indefinite' || !d.end
        ? `na czas nieokreślony od dnia ${start}`
        : k === 'trial'
          ? `na okres próbny od dnia ${start} do dnia ${end}`
          : `na czas określony od dnia ${start} do dnia ${end}`
  } else {
    period = d.end ? `na czas od dnia ${start} do dnia ${end}` : `na czas nieokreślony od dnia ${start}`
  }
  const rate =
    d.hourly_rate && d.hourly_rate > 0
      ? `${pln(d.hourly_rate)} zł brutto za 1 godzinę wykonywania zlecenia, nie mniej niż minimalna stawka godzinowa wynikająca z ustawy z dnia 10 października 2002 r. o minimalnym wynagrodzeniu za pracę`
      : 'minimalnej stawki godzinowej wynikającej z ustawy z dnia 10 października 2002 r. o minimalnym wynagrodzeniu za pracę, za 1 godzinę wykonywania zlecenia'
  const payment =
    d.kind === 'employment_contract'
      ? d.payment === 'cash'
        ? 'do rąk własnych Pracownika (na jego wniosek złożony w postaci papierowej lub elektronicznej)'
        : 'na rachunek płatniczy wskazany przez Pracownika'
      : d.payment === 'transfer'
        ? 'przelewem na rachunek bankowy wskazany przez Zleceniobiorcę'
        : 'gotówką do rąk Zleceniobiorcy lub osoby przez niego upoważnionej'
  return {
    'numer umowy': d.number || BLANK,
    'data zawarcia': plDate(d.contract_date),
    miejscowość: d.place || BLANK,
    firma: d.company.name || BLANK,
    'adres firmy': d.company.address || BLANK,
    'nip firmy': d.company.nip ? `NIP ${d.company.nip}` : 'NIP ' + BLANK,
    reprezentant: d.company.representative || BLANK,
    pracownik: who || BLANK,
    'adres pracownika': d.worker.address || BLANK,
    pesel: d.worker.pesel || BLANK,
    od: start,
    do: d.end ? end : 'czasu nieokreślonego',
    'okres umowy': period,
    'przedmiot umowy': d.subject?.trim() || DEFAULT_SUBJECT,
    stawka: rate,
    'dni wypłaty': String(d.payment_days ?? 7),
    stanowisko: d.position?.trim() || BLANK,
    'wymiar etatu': d.work_time?.trim() || DEFAULT_WORK_TIME,
    'miejsce pracy': d.workplace?.trim() || d.company.address || BLANK,
    wynagrodzenie: d.salary && d.salary > 0 ? `${pln(d.salary)} zł brutto (słownie: ${amountToWords(d.salary)} zł)` : BLANK,
    'data rozpoczęcia pracy': start,
    'sposób wypłaty': payment,
  }
}

const norm = (k: string) => k.trim().replace(/\s+/g, ' ').toLowerCase()

/** Wstawia wartości w miejsce {{pól}}. Nieznane pole zostaje tak, jak jest (widać je w podglądzie). */
export function fillTemplate(body: string, values: Record<string, string>, female: boolean) {
  const map = new Map(Object.entries(values).map(([k, v]) => [norm(k), v]))
  return body.replace(/\{\{\s*([^{}]{1,60}?)\s*\}\}/g, (all, key: string) => {
    const v = map.get(norm(key))
    if (v !== undefined) return v
    const forms = key.split('/')
    if (forms.length === 2 && forms[0].trim() && forms[1].trim()) return (female ? forms[1] : forms[0]).trim()
    return all
  })
}

/** Pola {{…}}, których program nie zna (literówki) – do ostrzeżenia w edytorze. */
export function unknownFields(body: string) {
  const known = new Set(TEMPLATE_FIELDS.map(f => norm(f.key)))
  const out = new Set<string>()
  for (const m of body.matchAll(/\{\{\s*([^{}]{1,60}?)\s*\}\}/g)) {
    const k = norm(m[1])
    if (known.has(k)) continue
    const forms = k.split('/')
    if (forms.length === 2 && forms[0].trim() && forms[1].trim()) continue
    out.add(m[1].trim())
  }
  return [...out]
}

/** Okres próbny: najwyżej 3 miesiące (art. 25 § 2 Kodeksu pracy). */
export function trialTooLong(start: string, end: string) {
  const s = new Date(`${start}T00:00:00Z`)
  const limit = new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth() + 3, s.getUTCDate()))
  return new Date(`${end}T00:00:00Z`) >= limit
}

// ——— Wbudowane szablony ———

const PARTIES_CIVIL = `zawarta w dniu **{{data zawarcia}}** w miejscowości **{{miejscowość}}** pomiędzy:

**{{firma}}** z siedzibą: {{adres firmy}}, {{NIP firmy}}, reprezentowaną przez {{reprezentant}}, zwaną dalej **Zleceniodawcą**,
a {{Panem/Panią}} **{{pracownik}}**, {{zamieszkałym/zamieszkałą}}: {{adres pracownika}}, PESEL: {{PESEL}}, {{zwanym/zwaną}} dalej **Zleceniobiorcą**.`

const rodo = (role: string, retention: string, sign: string) => `> Do umowy nr {{numer umowy}} z dnia {{data zawarcia}} – {{pracownik}}
## Klauzula informacyjna RODO
> Zgodnie z art. 13 Rozporządzenia Parlamentu Europejskiego i Rady (UE) 2016/679 z dnia 27 kwietnia 2016 r. (RODO) informujemy, że:
> 1. Administratorem Pani/Pana danych osobowych jest {{firma}}, {{adres firmy}}, {{NIP firmy}}.
> 2. Dane są przetwarzane w celu zawarcia i wykonania umowy (art. 6 ust. 1 lit. b RODO), wypełnienia obowiązków prawnych administratora, w szczególności z przepisów ${role === 'Pracownik' ? 'prawa pracy, ' : ''}podatkowych i ubezpieczeń społecznych (art. 6 ust. 1 lit. c RODO), a w zakresie danych podanych dobrowolnie – na podstawie zgody (art. 6 ust. 1 lit. a RODO).
> 3. Odbiorcami danych mogą być: Zakład Ubezpieczeń Społecznych, urząd skarbowy, biuro rachunkowe prowadzące kadry i płace, bank obsługujący wypłaty oraz dostawcy programów i usług informatycznych administratora.
> 4. Dane będą przechowywane ${retention}.
> 5. Ma Pani/Pan prawo dostępu do swoich danych, ich sprostowania, usunięcia lub ograniczenia przetwarzania, prawo do przenoszenia danych i wniesienia sprzeciwu, a także prawo cofnięcia zgody w dowolnym momencie (bez wpływu na zgodność z prawem przetwarzania przed jej cofnięciem) oraz prawo wniesienia skargi do Prezesa Urzędu Ochrony Danych Osobowych (ul. Stawki 2, 00-193 Warszawa).
> 6. Podanie danych wymaganych przepisami jest obowiązkowe, a pozostałych – dobrowolne. Bez danych wymaganych przepisami nie można zawrzeć umowy.
> 7. Dane nie będą przekazywane do państw trzecich ani wykorzystywane do zautomatyzowanego podejmowania decyzji, w tym profilowania.

Oświadczam, że {{zapoznałem/zapoznałam}} się z powyższą informacją. Wyrażam zgodę na przetwarzanie i przechowywanie moich danych osobowych podanych dobrowolnie (np. numer telefonu, adres e-mail) w celach związanych z zawarciem i wykonaniem umowy, przez okres jej trwania i rozliczeń po jej zakończeniu.

[PODPIS: ${sign}]`

const CIVIL_LAW_BODY = `# Umowa zlecenie
# nr {{numer umowy}}

${PARTIES_CIVIL}

## § 1. Przedmiot umowy
Zleceniobiorca zobowiązuje się na zlecenie Zleceniodawcy do wykonania następujących czynności: **{{przedmiot umowy}}**.

## § 2. Czas trwania umowy
Umowa zostaje zawarta {{okres umowy}}.

## § 3. Wynagrodzenie
1. Z tytułu wykonywania czynności opisanych w § 1 Zleceniobiorca otrzyma wynagrodzenie w wysokości {{stawka}}.
2. Liczbę godzin wykonania zlecenia Zleceniobiorca potwierdza w ewidencji (liście obecności) przekazywanej Zleceniodawcy do ostatniego dnia miesiąca.
3. Wynagrodzenie zostanie wypłacone {{sposób wypłaty}} w terminie {{dni wypłaty}} dni od przedłożenia rachunku do umowy.
4. Zleceniodawca potrąci z wynagrodzenia zaliczkę na podatek dochodowy i składki ZUS zgodnie z przepisami.
5. Zleceniobiorca oświadcza, że w zakresie wykonywanej umowy nie prowadzi działalności gospodarczej w rozumieniu ustawy o podatku dochodowym od osób fizycznych.

## § 4. Warunki wykonywania umowy
1. Zleceniobiorca wykonuje czynności z należytą starannością i nie powierza ich osobie trzeciej bez zgody Zleceniodawcy.
2. Zleceniobiorca nie może bez pisemnej zgody Zleceniodawcy zmienić uzgodnionego sposobu wykonywania zlecenia.
3. Zleceniobiorca udziela Zleceniodawcy potrzebnych informacji o przebiegu wykonywania zlecenia.

## § 5. Postanowienia końcowe
1. W sprawach nieuregulowanych umową mają zastosowanie przepisy Kodeksu cywilnego.
2. Spory rozstrzyga sąd powszechny właściwy dla siedziby Zleceniodawcy.
3. Zmiany umowy wymagają formy pisemnej pod rygorem nieważności.
4. Umowę sporządzono w dwóch jednobrzmiących egzemplarzach, po jednym dla każdej ze stron.

[PODPISY: Podpis Zleceniobiorcy | Podpis Zleceniodawcy (osoby reprezentującej)]

[NOWA STRONA]
${rodo('Zleceniobiorca', 'przez okres trwania umowy, a po jej zakończeniu przez okres przedawnienia roszczeń i okres przechowywania dokumentacji wymagany przepisami podatkowymi i ubezpieczeń społecznych', 'Data i czytelny podpis Zleceniobiorcy')}`

const EMPLOYMENT_BODY = `# Umowa o pracę
# nr {{numer umowy}}

zawarta w dniu **{{data zawarcia}}** w miejscowości **{{miejscowość}}** pomiędzy:

**{{firma}}** z siedzibą: {{adres firmy}}, {{NIP firmy}}, reprezentowaną przez {{reprezentant}}, zwaną dalej **Pracodawcą**,
a {{Panem/Panią}} **{{pracownik}}**, {{zamieszkałym/zamieszkałą}}: {{adres pracownika}}, PESEL: {{PESEL}}, {{zwanym/zwaną}} dalej **Pracownikiem**.

## § 1. Rodzaj umowy
Strony zawierają umowę o pracę **{{okres umowy}}**.

## § 2. Rodzaj pracy i miejsce jej wykonywania
1. Pracownik będzie wykonywać pracę na stanowisku: **{{stanowisko}}**.
2. Miejsce wykonywania pracy: {{miejsce pracy}}.
3. Szczegółowy zakres obowiązków Pracodawca przekaże Pracownikowi na piśmie.

## § 3. Wymiar czasu pracy i termin rozpoczęcia pracy
1. Wymiar czasu pracy: **{{wymiar etatu}}**.
2. Dzień rozpoczęcia pracy: **{{data rozpoczęcia pracy}}**.
3. Czas pracy nie przekracza 8 godzin na dobę i przeciętnie 40 godzin w przeciętnie pięciodniowym tygodniu pracy w przyjętym okresie rozliczeniowym (przy niepełnym etacie – proporcjonalnie).

## § 4. Wynagrodzenie
1. Pracownikowi przysługuje wynagrodzenie zasadnicze w wysokości **{{wynagrodzenie}}** miesięcznie.
2. Wynagrodzenie jest płatne raz w miesiącu, z dołu, nie później niż do 10. dnia następnego miesiąca kalendarzowego, {{sposób wypłaty}}.
3. Wynagrodzenie nie może być niższe niż minimalne wynagrodzenie za pracę (przy niepełnym etacie – proporcjonalnie do wymiaru czasu pracy).

## § 5. Postanowienia końcowe
1. W sprawach nieuregulowanych umową mają zastosowanie przepisy Kodeksu pracy oraz przepisy wewnętrzne obowiązujące u Pracodawcy.
2. Informację o warunkach zatrudnienia (art. 29 § 3 Kodeksu pracy) Pracodawca przekaże Pracownikowi w ciągu 7 dni od dnia dopuszczenia do pracy.
3. Zmiana warunków umowy wymaga formy pisemnej.
4. Spory rozstrzyga sąd pracy właściwy według przepisów Kodeksu postępowania cywilnego.
5. Umowę sporządzono w dwóch jednobrzmiących egzemplarzach, po jednym dla każdej ze stron.

[PODPISY: Podpis Pracownika | Podpis Pracodawcy (osoby reprezentującej)]

[NOWA STRONA]
${rodo('Pracownik', 'przez okres zatrudnienia, a po jego ustaniu przez okres przechowywania dokumentacji pracowniczej określony w Kodeksie pracy (co do zasady 10 lat od końca roku, w którym stosunek pracy ustał)', 'Data i czytelny podpis Pracownika')}`

export const BUILTIN_TEMPLATES: ContractTemplate[] = [
  { id: 'builtin:civil_law', name: 'Umowa zlecenie (wzór)', kind: 'civil_law', body: CIVIL_LAW_BODY, builtin: true },
  { id: 'builtin:employment_contract', name: 'Umowa o pracę (wzór)', kind: 'employment_contract', body: EMPLOYMENT_BODY, builtin: true },
]

export const builtinTemplate = (kind: TemplateKind) => BUILTIN_TEMPLATES.find(t => t.kind === kind)!

// ——— Treść → bloki do PDF ———

export type Seg = { t: string; b?: boolean }
export type Block =
  | { kind: 'title'; text: string }
  | { kind: 'heading'; text: string }
  | { kind: 'para'; segs: Seg[]; small?: boolean }
  | { kind: 'item'; label: string; segs: Seg[]; small?: boolean }
  | { kind: 'signatures'; left: string; right?: string }
  | { kind: 'gap' }
  | { kind: 'page' }

/** „ala **ma** kota” → segmenty z pogrubieniem. */
export function inline(text: string): Seg[] {
  const out: Seg[] = []
  const parts = text.split(/\*\*/)
  parts.forEach((t, i) => t && out.push({ t, b: i % 2 === 1 }))
  return out
}

/** Zamienia gotową treść (po wstawieniu pól) na bloki do złożenia PDF. */
export function parseContract(text: string): Block[] {
  const out: Block[] = []
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    let line = raw.trimEnd()
    if (!line.trim()) {
      if (out.length && out[out.length - 1].kind !== 'gap') out.push({ kind: 'gap' })
      continue
    }
    line = line.trim()
    let small = false
    if (line.startsWith('>')) {
      small = true
      line = line.slice(1).trim()
      if (!line) continue
    }
    let m: RegExpMatchArray | null
    if (/^\[\s*nowa strona\s*\]$/i.test(line)) out.push({ kind: 'page' })
    else if ((m = line.match(/^\[\s*podpisy\s*:?\s*([^|\]]*)(?:\|([^\]]*))?\]$/i))) out.push({ kind: 'signatures', left: m[1].trim() || 'Podpis', right: (m[2] ?? '').trim() || 'Podpis' })
    else if ((m = line.match(/^\[\s*podpis\s*:?\s*([^\]]*)\]$/i))) out.push({ kind: 'signatures', left: m[1].trim() || 'Podpis' })
    else if (line.startsWith('## ')) out.push({ kind: 'heading', text: line.slice(3).replace(/\*\*/g, '').trim() })
    else if (line.startsWith('# ')) out.push({ kind: 'title', text: line.slice(2).replace(/\*\*/g, '').trim() })
    else if ((m = line.match(/^(\d{1,2}[.)])\s+(.*)$/))) out.push({ kind: 'item', label: m[1], segs: inline(m[2]), small })
    else if ((m = line.match(/^[-•]\s+(.*)$/))) out.push({ kind: 'item', label: '•', segs: inline(m[1]), small })
    else out.push({ kind: 'para', segs: inline(line), small })
  }
  while (out.length && out[out.length - 1].kind === 'gap') out.pop()
  return out
}

// ——— Oświadczenie zleceniobiorcy do celów ZUS ———

/** Odpowiedź w oświadczeniu: null = do zaznaczenia ręcznie na wydruku („TAK / NIE*”). */
export type YesNo = 'yes' | 'no' | null
/** new – pełne oświadczenie, unchanged – „poprzednie oświadczenie pozostaje w mocy”, none – bez oświadczenia. */
export type StatementMode = 'new' | 'unchanged' | 'none'
export type BusinessBase = 'full' | 'preferential' | 'start'
export type PensionKind = 'none' | 'retirement' | 'disability'
export type DisabilityLevel = 'none' | 'light' | 'moderate' | 'severe'

export interface ZusStatement {
  mode: StatementMode
  /** Data poprzedniego oświadczenia (wariant „bez zmian”), YYYY-MM-DD. */
  previous_date?: string | null
  other_employment?: YesNo
  other_employer?: string
  /** Wynagrodzenie z umowy o pracę co najmniej minimalne. */
  other_employment_min?: YesNo
  other_civil?: YesNo
  /** Podstawa składek z wcześniejszego zlecenia co najmniej minimalne wynagrodzenie. */
  other_civil_min?: YesNo
  business?: YesNo
  business_base?: BusinessBase | null
  student?: YesNo
  school?: string
  pension?: PensionKind | null
  disability?: DisabilityLevel | null
  unemployed?: YesNo
  parental?: YesNo
  sickness?: YesNo
}

export const STATEMENT_MODE_LABELS: Record<StatementMode, string> = {
  new: 'Nowe oświadczenie (pełne)',
  unchanged: 'Bez zmian – poprzednie oświadczenie pozostaje w mocy',
  none: 'Nie dołączaj oświadczenia',
}
export const BUSINESS_BASE_LABELS: Record<BusinessBase, string> = {
  full: 'od pełnej podstawy (co najmniej 60% prognozowanego przeciętnego wynagrodzenia)',
  preferential: 'od preferencyjnej podstawy (30% minimalnego wynagrodzenia albo mały ZUS plus)',
  start: 'korzystam z ulgi na start (opłacam tylko składkę zdrowotną)',
}
export const PENSION_LABELS: Record<PensionKind, string> = { none: 'NIE', retirement: 'TAK – emerytura', disability: 'TAK – renta' }
export const DISABILITY_LABELS: Record<DisabilityLevel, string> = { none: 'NIE', light: 'TAK – lekki', moderate: 'TAK – umiarkowany', severe: 'TAK – znaczny' }

const clean = (s: string | undefined) => (s ?? '').replace(/[{}[\]*#>]/g, '').replace(/\s+/g, ' ').trim()

const STATEMENT_HEAD = `> Załącznik do umowy zlecenia nr {{numer umowy}} z dnia {{data zawarcia}}
## Oświadczenie zleceniobiorcy
## do celów ubezpieczeń społecznych i ubezpieczenia zdrowotnego`

const STATEMENT_FOOT = `Zobowiązuję się niezwłocznie, na piśmie, poinformować Zleceniodawcę o każdej zmianie danych zawartych w tym oświadczeniu. Przyjmuję do wiadomości, że podanie nieprawdziwych danych może skutkować obowiązkiem pokrycia przeze mnie należnych składek wraz z odsetkami za zwłokę.`

/**
 * Treść oświadczenia zleceniobiorcy (z polami {{…}}, wstawianymi jak w umowie) – osobna strona za umową.
 * Pusta odpowiedź drukuje się jako „TAK / NIE*” do skreślenia ręcznie.
 */
export function statementText(s: ZusStatement): string {
  if (s.mode === 'none') return ''
  if (s.mode === 'unchanged') {
    const prev = s.previous_date && /^\d{4}-\d{2}-\d{2}$/.test(s.previous_date) ? `w dniu ${plDate(s.previous_date)}` : `w dniu ${BLANK}`
    return `${STATEMENT_HEAD}

Ja, {{niżej podpisany/niżej podpisana}} **{{pracownik}}**, PESEL: {{PESEL}}, oświadczam, że dane zawarte w moim poprzednim oświadczeniu złożonym Zleceniodawcy ${prev} (dotyczące zatrudnienia u innego pracodawcy, innych umów zlecenia, działalności gospodarczej, statusu ucznia lub studenta, emerytury lub renty, niepełnosprawności oraz dobrowolnego ubezpieczenia chorobowego) **pozostają bez zmian i są nadal w mocy** w odniesieniu do niniejszej umowy.

${STATEMENT_FOOT}

[PODPIS: Data i czytelny podpis Zleceniobiorcy]`
  }
  let blank = false
  const yn = (v: YesNo | undefined) => {
    if (v === 'yes' || v === 'no') return v === 'yes' ? '**TAK**' : '**NIE**'
    blank = true
    return 'TAK / NIE*'
  }
  const pick = <K extends string>(v: K | null | undefined, labels: Record<K, string>) => {
    if (v) return `**${labels[v]}**`
    blank = true
    return `${Object.values<string>(labels).join(' / ')}*`
  }
  // dopisek liczony tylko, gdy potrzebny (inaczej puste pytanie oznaczyłoby przypis „niepotrzebne skreślić”)
  const ifYes = (v: YesNo | undefined, more: () => string) => {
    if (v === 'no') return ''
    const t = more()
    return ` ${v === 'yes' ? t[0].toUpperCase() + t.slice(1) : `Jeśli tak – ${t}`}`
  }
  const lines = [
    `1. Jestem {{zatrudniony/zatrudniona}} na podstawie umowy o pracę u innego pracodawcy: ${yn(s.other_employment)}.` +
      ifYes(s.other_employment, () => `pracodawca: ${clean(s.other_employer) || BLANK}; moje wynagrodzenie z tej umowy w miesiącu jest co najmniej równe minimalnemu wynagrodzeniu za pracę: ${yn(s.other_employment_min)}.`),
    `2. Mam zawartą wcześniej inną umowę zlecenia (albo umowę o świadczenie usług) z innym zleceniodawcą: ${yn(s.other_civil)}.` +
      ifYes(s.other_civil, () => `podstawa wymiaru składek z tej umowy w miesiącu wynosi co najmniej minimalne wynagrodzenie za pracę: ${yn(s.other_civil_min)}.`),
    `3. Prowadzę pozarolniczą działalność gospodarczą: ${yn(s.business)}.` + ifYes(s.business, () => `składki na ubezpieczenia społeczne opłacam ${pick(s.business_base, BUSINESS_BASE_LABELS)}.`),
    `4. Jestem uczniem szkoły ponadpodstawowej lub studentem i nie {{ukończyłem/ukończyłam}} 26 lat: ${yn(s.student)}.` + ifYes(s.student, () => `szkoła lub uczelnia: ${clean(s.school) || BLANK}.`),
    `5. Mam ustalone prawo do emerytury lub renty: ${pick(s.pension, PENSION_LABELS)}.`,
    `6. Mam orzeczony stopień niepełnosprawności: ${pick(s.disability, DISABILITY_LABELS)}.`,
    `7. Jestem {{zarejestrowany/zarejestrowana}} w urzędzie pracy jako osoba bezrobotna: ${yn(s.unemployed)}.`,
    `8. Przebywam na urlopie wychowawczym albo pobieram zasiłek macierzyński lub zasiłek w wysokości zasiłku macierzyńskiego: ${yn(s.parental)}.`,
    `9. Wnoszę o objęcie mnie dobrowolnym ubezpieczeniem chorobowym z tytułu tej umowy: ${yn(s.sickness)}.`,
  ]
  const text = `${STATEMENT_HEAD}

Ja, {{niżej podpisany/niżej podpisana}} **{{pracownik}}**, PESEL: {{PESEL}}, {{zamieszkały/zamieszkała}}: {{adres pracownika}}, oświadczam, że:
${lines.join('\n')}

${STATEMENT_FOOT}

[PODPIS: Data i czytelny podpis Zleceniobiorcy]`
  return blank ? `${text}\n> * niepotrzebne skreślić` : text
}

/** Dokleja oświadczenie zleceniobiorcy od nowej strony (tylko umowa zlecenie). */
export function withStatement(body: string, kind: TemplateKind, s: ZusStatement | null | undefined) {
  if (kind !== 'civil_law' || !s) return body
  const st = statementText(s)
  return st ? `${body.trimEnd()}\n\n[NOWA STRONA]\n${st}` : body
}

/**
 * Krótka podpowiedź dla księgowej, co z oświadczenia wynika dla składek (tylko jasne przypadki).
 * Nie trafia na wydruk.
 */
export function statementEffect(s: ZusStatement): string | null {
  if (s.mode !== 'new') return null
  if (s.student === 'yes') return 'Student lub uczeń do 26 lat: bez składek ZUS i zdrowotnej.'
  if (s.other_employment === 'yes' && s.other_employment_min === 'yes')
    return 'Umowa o pracę u innego pracodawcy z co najmniej minimalnym wynagrodzeniem: z tego zlecenia obowiązkowa tylko składka zdrowotna, emerytalne i rentowe dobrowolnie (na wniosek).'
  if (s.other_civil === 'yes' && s.other_civil_min === 'yes')
    return 'Wcześniejsze zlecenie z podstawą co najmniej minimalną: emerytalne i rentowe z tego zlecenia dobrowolne (na wniosek), zdrowotna obowiązkowa.'
  if (s.other_employment === 'no' && s.other_civil === 'no' && s.business === 'no' && s.student === 'no')
    return 'Brak innych tytułów: obowiązkowe emerytalne, rentowe, wypadkowe i zdrowotna; chorobowe tylko na wniosek.'
  return null
}

/**
 * Pola, których dane są puste (w umowie zostanie miejsce „……” do wpisania ręcznie) – tylko te użyte w treści.
 * Zwraca opisy pól, np. „PESEL osoby”.
 */
export function missingFields(body: string, values: Record<string, string>) {
  const used = new Set([...body.matchAll(/\{\{\s*([^{}]{1,60}?)\s*\}\}/g)].map(m => norm(m[1])))
  return TEMPLATE_FIELDS.filter(f => used.has(norm(f.key)) && (values[norm(f.key)] ?? '').includes(BLANK)).map(f => f.label)
}
