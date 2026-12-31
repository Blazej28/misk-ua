import { APP_LOCALE } from '@/lib/country'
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
export const TEMPLATE_KIND_LABELS: Record<TemplateKind, string> = {
  civil_law: 'Цивільно-правовий договір',
  employment_contract: 'Трудовий договір',
}
/** Przedrostek numeru umowy: UZ 3/2026, UoP 1/2026. */
export const NUMBER_PREFIX: Record<TemplateKind, string> = { civil_law: 'ЦПД', employment_contract: 'ТД' }

export interface ContractTemplate {
  id: string // 'builtin:…' albo uuid szablonu firmy
  name: string
  kind: TemplateKind
  body: string
  builtin?: boolean
  /** szablon firmy zatwierdzony do umów do podpisu (null = niezatwierdzony) */
  approved_at?: string | null
}

export const MAX_TEMPLATE_LENGTH = 30000

export type EmploymentKind = 'trial' | 'fixed' | 'indefinite'
export const EMPLOYMENT_KIND_LABELS: Record<EmploymentKind, string> = {
  trial: 'З випробуванням',
  fixed: 'Строковий',
  indefinite: 'Безстроковий',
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
  /** godziny tygodniowo (pełny etat 40) – do opisu norm czasu pracy */
  hours_per_week?: number | null
  /** 'hourly' = stawka za godzinę pracy (domyślnie miesięczna) */
  salary_type?: 'monthly' | 'hourly'
  /** inne składniki wynagrodzenia (premie, dodatki) – art. 29 § 1 pkt 2 Kodeksu pracy */
  other_pay?: string
}

export const DEFAULT_SUBJECT = 'Загальнобудівельні роботи відповідно до завдань Замовника'
export const DEFAULT_WORK_TIME = 'повний робочий день, 40 годин на тиждень'

/** Kobieta, gdy przedostatnia cyfra PESEL jest parzysta. Bez PESEL zakładamy formę męską. */
export const isFemale = (code: string | null | undefined) =>
  !!code && /^\d{10}$/.test(code) && Number(code[8]) % 2 === 0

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
export function nextContractNumber(
  existing: (string | null | undefined)[],
  year: number,
  kind: TemplateKind = 'civil_law',
) {
  let max = 0
  for (const n of existing) {
    const s = (n ?? '').trim()
    const isUop = s.toLowerCase().startsWith(NUMBER_PREFIX.employment_contract.toLowerCase())
    if (isUop !== (kind === 'employment_contract')) continue
    const m = s.match(/(\d+)\s*\/\s*(\d{4})\s*$/)
    if (m && Number(m[2]) === year) max = Math.max(max, Number(m[1]))
  }
  return `${NUMBER_PREFIX[kind]} ${max + 1}/${year}`
}

const pln = (v: number) =>
  v.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/[\u00a0\u202f]/g, ' ')
/** 2026-12-01 → 01.12.2026 */
export const plDate = (iso: string | null | undefined) =>
  iso && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.split('-').reverse().join('.') : (iso ?? '')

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
  { key: 'czas pracy', label: 'Normy czasu pracy (godziny na dobę i w tygodniu)', kinds: ['employment_contract'] },
  { key: 'miejsce pracy', label: 'Miejsce wykonywania pracy', kinds: ['employment_contract'] },
  { key: 'wynagrodzenie', label: 'Wynagrodzenie (kwota brutto słownie)', kinds: ['employment_contract'] },
  {
    key: 'wynagrodzenie zasadnicze',
    label: 'Wynagrodzenie z okresem (miesięcznie / za godzinę)',
    kinds: ['employment_contract'],
  },
  { key: 'inne składniki wynagrodzenia', label: 'Inne składniki wynagrodzenia', kinds: ['employment_contract'] },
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
        ? `безстроковий, з ${start}`
        : k === 'trial'
          ? `строковий, з ${start} по ${end}, з випробуванням строком 3 місяці (ст. 26 КЗпП)`
          : `строковий, з ${start} по ${end}`
  } else {
    period = d.end ? `з ${start} по ${end}` : `з ${start} на невизначений строк`
  }
  const rate = d.hourly_rate && d.hourly_rate > 0 ? `${pln(d.hourly_rate)} грн за годину` : BLANK + ' грн за годину'
  const payment = d.payment === 'cash' ? 'готівкою' : 'безготівково на банківський рахунок, зазначений отримувачем'
  return {
    'numer umowy': d.number || BLANK,
    'data zawarcia': plDate(d.contract_date),
    miejscowość: d.place || BLANK,
    firma: d.company.name || BLANK,
    'adres firmy': d.company.address || BLANK,
    'nip firmy': d.company.nip ? `код ЄДРПОУ ${d.company.nip}` : 'код ЄДРПОУ ' + BLANK,
    reprezentant: d.company.representative || BLANK,
    pracownik: who || BLANK,
    'adres pracownika': d.worker.address || BLANK,
    pesel: d.worker.pesel || BLANK,
    od: start,
    do: d.end ? end : 'безстроково',
    'okres umowy': period,
    'przedmiot umowy': d.subject?.trim() || DEFAULT_SUBJECT,
    stawka: rate,
    'dni wypłaty': String(d.payment_days ?? 7),
    stanowisko: d.position?.trim() || BLANK,
    'wymiar etatu': d.work_time?.trim() || DEFAULT_WORK_TIME,
    'miejsce pracy': d.workplace?.trim() || d.company.address || BLANK,
    wynagrodzenie: d.salary && d.salary > 0 ? `${pln(d.salary)} грн на місяць (до оподаткування)` : BLANK,
    'data rozpoczęcia pracy': start,
    'sposób wypłaty': payment,
  }
}

/** „1/2 etatu”, „pełny etat (1/1)” → godziny tygodniowo; bez ułamka – pełny etat. */
export function hoursFromText(t: string | null | undefined) {
  const m = (t ?? '').match(/(\d{1,2})\s*\/\s*(\d{1,2})/)
  const a = m ? Number(m[1]) : 0
  const b = m ? Number(m[2]) : 0
  return a && b && a <= b ? (a / b) * 40 : 40
}

/** Normy czasu pracy: pełny etat 8 h/dobę i 40 h tygodniowo, niepełny – proporcjonalnie. */
export function workHours(h: number | null | undefined) {
  const n = Number(h) > 0 ? Math.min(40, Number(h)) : 40
  const fmt = (x: number) => String(Math.round(x * 100) / 100).replace('.', ',')
  return n >= 40
    ? '8 godzin na dobę, tygodniowa norma czasu pracy 40 godzin'
    : `przeciętnie ${fmt(n / 5)} godz. na dobę, tygodniowa norma czasu pracy ${fmt(n)} godz.`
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

const rodo = (
  role: string,
  retention: string,
  sign: string,
) => `> Do umowy nr {{numer umowy}} z dnia {{data zawarcia}} – {{pracownik}}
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
// ——— Wbudowane szablony ———

// Зразки – допоміжні, перед використанням потребують юридичної перевірки (КЗпП, ЦК України).

const PD = `> До договору № {{numer umowy}} від {{data zawarcia}} – {{pracownik}}
## Повідомлення про обробку персональних даних
> Відповідно до Закону України «Про захист персональних даних»:
> 1. Володілець персональних даних – {{firma}}, {{adres firmy}}, {{NIP firmy}}.
> 2. Мета обробки – укладення та виконання договору, ведення кадрового обліку, виконання вимог податкового законодавства та законодавства про єдиний внесок.
> 3. Дані можуть передаватися ДПС України, Пенсійному фонду України, банку та бухгалтеру, що веде облік.
> 4. Дані зберігаються протягом строків, визначених законодавством.
> 5. Суб'єкт персональних даних має права, передбачені ст. 8 Закону, зокрема на доступ, виправлення та видалення даних, а також на звернення до Уповноваженого Верховної Ради України з прав людини.

Підтверджую, що ознайомився/ознайомилася з повідомленням і даю згоду на обробку персональних даних.

[PODPIS: Дата та підпис]`

const CIVIL_LAW_BODY = `# Договір про надання послуг
# № {{numer umowy}}

м. {{miejscowość}}, {{data zawarcia}}

**{{firma}}**, місцезнаходження: {{adres firmy}}, {{NIP firmy}}, в особі {{reprezentant}} (далі – **Замовник**),
та **{{pracownik}}**, місце проживання: {{adres pracownika}}, РНОКПП: {{PESEL}} (далі – **Виконавець**),
уклали цей договір відповідно до глави 63 Цивільного кодексу України про таке:

## 1. Предмет договору
1. Виконавець зобов'язується надати послуги: **{{przedmiot umowy}}**, а Замовник – оплатити їх.
2. Виконавець надає послуги особисто, самостійно організовує свою роботу і не підпорядковується правилам внутрішнього трудового розпорядку Замовника.

## 2. Строк договору
1. Договір діє {{okres umowy}}.

## 3. Оплата
1. Вартість послуг становить {{stawka}} відповідно до фактично наданих послуг.
2. Факт надання послуг підтверджується актом приймання-передачі наданих послуг.
3. Оплата здійснюється {{sposób wypłaty}} протягом {{dni wypłaty}} днів після підписання акта.
4. Замовник як податковий агент утримує податок на доходи фізичних осіб і військовий збір та нараховує єдиний внесок відповідно до законодавства.

## 4. Прикінцеві положення
1. Кожна сторона може розірвати договір, письмово повідомивши іншу сторону не пізніше ніж за 10 днів.
2. В усьому, що не передбачено договором, сторони керуються Цивільним кодексом України.
3. Договір складено у двох примірниках, по одному для кожної сторони.

[PODPISY: Підпис Виконавця | Підпис Замовника]

[НОВА СТОРІНКА]
${PD}`

/**
 * Umowa o pracę według wzoru biura rachunkowego (B1. Umowa o pracę – okres próbny), z rodzajem umowy
 * dobieranym z danych (okres próbny / czas określony / czas nieokreślony). Domyślny wzór umowy o pracę.
 */
const EMPLOYMENT_BODY = `# Трудовий договір
# № {{numer umowy}}

м. {{miejscowość}}, {{data zawarcia}}

**{{firma}}**, місцезнаходження: {{adres firmy}}, {{NIP firmy}}, в особі {{reprezentant}} (далі – **Роботодавець**),
та **{{pracownik}}**, місце проживання: {{adres pracownika}}, РНОКПП: {{PESEL}} (далі – **Працівник**),
уклали цей трудовий договір відповідно до ст. 21, 24 Кодексу законів про працю України про таке:

## 1. Посада та місце роботи
1. Працівник приймається на посаду: **{{stanowisko}}**.
2. Місце роботи: {{miejsce pracy}}.

## 2. Початок роботи та строк договору
1. Дата початку роботи: **{{data rozpoczęcia pracy}}**.
2. Договір: **{{okres umowy}}**.
3. Роботодавець до початку роботи повідомляє ДПС про прийняття працівника на роботу.

## 3. Режим роботи та відпустка
1. Тривалість робочого часу: **{{wymiar etatu}}**.
2. Працівнику надається щорічна основна відпустка тривалістю не менше 24 календарних днів.

## 4. Оплата праці
1. Посадовий оклад: **{{wynagrodzenie}}**, не менше мінімальної заробітної плати.
2. Заробітна плата виплачується двічі на місяць {{sposób wypłaty}}.
3. Роботодавець утримує податок на доходи фізичних осіб і військовий збір та сплачує єдиний внесок відповідно до законодавства.

## 5. Прикінцеві положення
1. Договір може бути змінений або припинений на підставах, передбачених КЗпП України.
2. В усьому, що не передбачено договором, сторони керуються законодавством про працю України.
3. Договір складено у двох примірниках, по одному для кожної сторони.

[PODPISY: Підпис Працівника | Підпис Роботодавця]

[НОВА СТОРІНКА]
${PD}`

export const BUILTIN_TEMPLATES: ContractTemplate[] = [
  {
    id: 'builtin:civil_law',
    name: 'Цивільно-правовий договір (зразок)',
    kind: 'civil_law',
    body: CIVIL_LAW_BODY,
    builtin: true,
  },
  {
    id: 'builtin:employment_contract',
    name: 'Трудовий договір (зразок)',
    kind: 'employment_contract',
    body: EMPLOYMENT_BODY,
    builtin: true,
  },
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
    if (/^\[\s*(nowa strona|nová strana|нова сторінка)\s*\]$/i.test(line)) out.push({ kind: 'page' })
    else if ((m = line.match(/^\[\s*podpisy\s*:?\s*([^|\]]*)(?:\|([^\]]*))?\]$/i)))
      out.push({ kind: 'signatures', left: m[1].trim() || 'Podpis', right: (m[2] ?? '').trim() || 'Podpis' })
    else if ((m = line.match(/^\[\s*podpis\s*:?\s*([^\]]*)\]$/i)))
      out.push({ kind: 'signatures', left: m[1].trim() || 'Podpis' })
    else if (line.startsWith('## ')) out.push({ kind: 'heading', text: line.slice(3).replace(/\*\*/g, '').trim() })
    else if (line.startsWith('# ')) out.push({ kind: 'title', text: line.slice(2).replace(/\*\*/g, '').trim() })
    else if ((m = line.match(/^(\d{1,2}[.)])\s+(.*)$/)))
      out.push({ kind: 'item', label: m[1], segs: inline(m[2]), small })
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
  unchanged: 'Bez zmian (poprzednie w mocy)',
  none: 'Bez oświadczenia',
}
export const BUSINESS_BASE_LABELS: Record<BusinessBase, string> = {
  full: 'od pełnej podstawy (co najmniej 60% prognozowanego przeciętnego wynagrodzenia)',
  preferential: 'od preferencyjnej podstawy (30% minimalnego wynagrodzenia albo mały ZUS plus)',
  start: 'korzystam z ulgi na start (opłacam tylko składkę zdrowotną)',
}
export const PENSION_LABELS: Record<PensionKind, string> = {
  none: 'NIE',
  retirement: 'TAK – emerytura',
  disability: 'TAK – renta',
}
export const DISABILITY_LABELS: Record<DisabilityLevel, string> = {
  none: 'NIE',
  light: 'TAK – lekki',
  moderate: 'TAK – umiarkowany',
  severe: 'TAK – znaczny',
}

const clean = (s: string | undefined) =>
  (s ?? '')
    .replace(/[{}[\]*#>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()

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
    const prev =
      s.previous_date && /^\d{4}-\d{2}-\d{2}$/.test(s.previous_date)
        ? `w dniu ${plDate(s.previous_date)}`
        : `w dniu ${BLANK}`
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
      ifYes(
        s.other_employment,
        () =>
          `pracodawca: ${clean(s.other_employer) || BLANK}; moje wynagrodzenie z tej umowy w miesiącu jest co najmniej równe minimalnemu wynagrodzeniu za pracę: ${yn(s.other_employment_min)}.`,
      ),
    `2. Mam zawartą wcześniej inną umowę zlecenia (albo umowę o świadczenie usług) z innym zleceniodawcą: ${yn(s.other_civil)}.` +
      ifYes(
        s.other_civil,
        () =>
          `podstawa wymiaru składek z tej umowy w miesiącu wynosi co najmniej minimalne wynagrodzenie za pracę: ${yn(s.other_civil_min)}.`,
      ),
    `3. Prowadzę pozarolniczą działalność gospodarczą: ${yn(s.business)}.` +
      ifYes(
        s.business,
        () => `składki na ubezpieczenia społeczne opłacam ${pick(s.business_base, BUSINESS_BASE_LABELS)}.`,
      ),
    `4. Jestem uczniem szkoły ponadpodstawowej lub studentem i nie {{ukończyłem/ukończyłam}} 26 lat: ${yn(s.student)}.` +
      ifYes(s.student, () => `szkoła lub uczelnia: ${clean(s.school) || BLANK}.`),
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
  return TEMPLATE_FIELDS.filter(f => used.has(norm(f.key)) && (values[norm(f.key)] ?? '').includes(BLANK)).map(
    f => f.label,
  )
}
