/**
 * Informacja dodatkowa do e-Sprawozdania jako lista pytań (zał. 5 UoR – jednostka mała, zał. 4 UoR – jednostka mikro).
 * Na każde pytanie trzeba odpowiedzieć: „Nie dotyczy” wstawia zdanie `no`, „Dotyczy” – tekst księgowej.
 * Program niczego nie oświadcza sam: bez kompletu odpowiedzi pliku nie da się pobrać.
 */

import { DEFAULT_INTRO, DEFAULT_INTRO_MIKRO, type EsfIntro, type EsfUnit } from './e-sprawozdanie'
import { synthetic } from './chart'
import type { LedgerLine, Statements } from './ledger'
import { round2 } from '@/lib/utils'

export interface NoteQuestion {
  key: string
  units: EsfUnit[]
  /** tytuł pozycji w pliku i pytanie na ekranie */
  title: string
  question: string
  /** co wpisać, gdy dotyczy */
  hint: string
  /** zdanie w pliku, gdy nie dotyczy */
  no: string
}

export const NOTE_QUESTIONS: NoteQuestion[] = [
  {
    key: 'assets',
    units: ['mala'],
    title: 'Zmiany wartości aktywów trwałych',
    question: 'Czy firma miała środki trwałe, wartości niematerialne i prawne albo inwestycje długoterminowe?',
    hint: 'Dla każdej grupy: stan na początek roku, zwiększenia, zmniejszenia i stan końcowy, osobno wartość brutto i umorzenie. „Wstaw z ksiąg” daje sumy z kont 010, 020, 071, 072 i 080 – rozbij je na grupy rodzajowe.',
    no: 'Jednostka nie posiadała w roku obrotowym środków trwałych, wartości niematerialnych i prawnych ani inwestycji długoterminowych.',
  },
  {
    key: 'impairment',
    units: ['mala'],
    title: 'Odpisy aktualizujące aktywa trwałe',
    question: 'Czy były odpisy aktualizujące wartość aktywów trwałych?',
    hint: 'Kwota odpisów, osobno dla aktywów niefinansowych i finansowych.',
    no: 'W roku obrotowym nie dokonano odpisów aktualizujących wartość aktywów trwałych.',
  },
  {
    key: 'goodwill',
    units: ['mala'],
    title: 'Wartość firmy',
    question: 'Czy w bilansie jest wartość firmy?',
    hint: 'Kwota i wyjaśnienie okresu odpisywania.',
    no: 'Jednostka nie wykazuje wartości firmy.',
  },
  {
    key: 'fair_value',
    units: ['mala'],
    title: 'Wycena według wartości godziwej',
    question: 'Czy jakieś aktywa lub instrumenty finansowe są wyceniane według wartości godziwej?',
    hint: 'Założenia wyceny, wartość w bilansie, skutki przeszacowania, zmiany kapitału z aktualizacji wyceny.',
    no: 'Jednostka nie wycenia składników aktywów ani instrumentów finansowych według wartości godziwej.',
  },
  {
    key: 'prepaid_finance',
    units: ['mala'],
    title: 'Rozliczenia międzyokresowe od otrzymanych środków finansowych',
    question:
      'Czy w czynnych rozliczeniach międzyokresowych jest różnica między otrzymanymi środkami a zobowiązaniem do ich zwrotu?',
    hint: 'Kwota takich rozliczeń, np. dyskonto pożyczki lub obligacji.',
    no: 'Nie wystąpiły czynne rozliczenia międzyokresowe kosztów stanowiące różnicę między wartością otrzymanych finansowych składników aktywów a zobowiązaniem zapłaty za nie.',
  },
  {
    key: 'long_debt',
    units: ['mala'],
    title: 'Zobowiązania o okresie spłaty powyżej 5 lat',
    question: 'Czy są zobowiązania długoterminowe z terminem spłaty powyżej 5 lat?',
    hint: 'Kwoty według pozycji bilansu, np. kredyt inwestycyjny.',
    no: 'Jednostka nie ma zobowiązań długoterminowych o pozostałym okresie spłaty powyżej 5 lat.',
  },
  {
    key: 'secured',
    units: ['mala'],
    title: 'Zobowiązania zabezpieczone na majątku',
    question: 'Czy jakieś zobowiązania są zabezpieczone na majątku firmy?',
    hint: 'Łączna kwota oraz rodzaj zabezpieczenia: hipoteka, zastaw, przewłaszczenie.',
    no: 'Jednostka nie ma zobowiązań zabezpieczonych na swoim majątku.',
  },
  {
    key: 'split_items',
    units: ['mala'],
    title: 'Składniki wykazane w kilku pozycjach bilansu',
    question: 'Czy ten sam składnik jest w kilku pozycjach bilansu, np. kredyt w części długo- i krótkoterminowej?',
    hint: 'Który składnik, w jakich pozycjach i w jakich kwotach.',
    no: 'Nie występują składniki aktywów lub pasywów wykazane w więcej niż jednej pozycji bilansu.',
  },
  {
    key: 'contingent',
    units: ['mala', 'mikro'],
    title: 'Zobowiązania warunkowe, gwarancje i poręczenia',
    question: 'Czy firma ma zobowiązania spoza bilansu: gwarancje, poręczenia, weksle, sprawy sporne?',
    hint: 'Łączna kwota, charakter i zabezpieczenie; osobno wobec jednostek powiązanych i dotyczące emerytur.',
    no: 'Jednostka nie ma zobowiązań finansowych ani warunkowych nieuwzględnionych w bilansie, w tym z tytułu udzielonych gwarancji i poręczeń, także wekslowych, dotyczących emerytur oraz wobec jednostek powiązanych lub stowarzyszonych.',
  },
  {
    key: 'construction',
    units: ['mala'],
    title: 'Koszt wytworzenia środków trwałych w budowie',
    question: 'Czy w roku były środki trwałe w budowie?',
    hint: 'Koszt wytworzenia, w tym odsetki i różnice kursowe, które go powiększyły.',
    no: 'W roku obrotowym jednostka nie ponosiła kosztów wytworzenia środków trwałych w budowie.',
  },
  {
    key: 'stock_interest',
    units: ['mala'],
    title: 'Odsetki i różnice kursowe w cenie towarów i produktów',
    question: 'Czy odsetki lub różnice kursowe powiększyły cenę towarów albo koszt produktów?',
    hint: 'Kwota odsetek i różnic kursowych.',
    no: 'Odsetki ani różnice kursowe nie powiększyły ceny nabycia towarów ani kosztu wytworzenia produktów.',
  },
  {
    key: 'exceptional',
    units: ['mala'],
    title: 'Przychody i koszty o nadzwyczajnej wartości lub incydentalne',
    question: 'Czy były wyjątkowo duże albo jednorazowe przychody lub koszty?',
    hint: 'Kwota i opis, np. sprzedaż nieruchomości, odszkodowanie, szkoda.',
    no: 'W roku obrotowym nie wystąpiły przychody ani koszty o nadzwyczajnej wartości lub incydentalne.',
  },
  {
    key: 'board_loans',
    units: ['mala', 'mikro'],
    title: 'Zaliczki, pożyczki i poręczenia dla członków organów',
    question: 'Czy zarząd, rada nadzorcza lub prokurenci dostali zaliczki, pożyczki albo poręczenia?',
    hint: 'Kwoty ogółem, oprocentowanie, główne warunki, kwoty spłacone, odpisane lub umorzone.',
    no: 'Jednostka nie udzieliła zaliczek, kredytów ani pożyczek osobom wchodzącym w skład organów zarządzających, nadzorujących i administrujących ani nie zaciągnęła w ich imieniu zobowiązań tytułem gwarancji i poręczeń.',
  },
  {
    key: 'after_date',
    units: ['mala'],
    title: 'Zdarzenia po dniu bilansowym',
    question: 'Czy po końcu roku stało się coś istotnego, czego nie ma w sprawozdaniu?',
    hint: 'Co się stało i jak wpływa na majątek, finanse i wynik.',
    no: 'Po dniu bilansowym nie nastąpiły istotne zdarzenia nieuwzględnione w sprawozdaniu finansowym.',
  },
  {
    key: 'policy_change',
    units: ['mala'],
    title: 'Zmiany zasad rachunkowości',
    question: 'Czy w roku zmieniły się zasady (polityka) rachunkowości albo układ sprawozdania?',
    hint: 'Co się zmieniło, dlaczego i jaki to ma wpływ.',
    no: 'W roku obrotowym nie zmieniono zasad (polityki) rachunkowości ani sposobu sporządzania sprawozdania finansowego.',
  },
  {
    key: 'comparability',
    units: ['mala'],
    title: 'Porównywalność danych z rokiem poprzednim',
    question: 'Czy dane za rok poprzedni trzeba było przekształcić albo są nieporównywalne?',
    hint: 'Dane liczbowe z wyjaśnieniem, co je różni.',
    no: 'Dane za rok poprzedzający są porównywalne z danymi za rok obrotowy.',
  },
  {
    key: 'group',
    units: ['mala'],
    title: 'Skonsolidowane sprawozdanie grupy',
    question: 'Czy spółka jest zależna od firmy, która sporządza skonsolidowane sprawozdanie?',
    hint: 'Nazwa i siedziba jednostki, która sporządza sprawozdanie na najniższym szczeblu grupy.',
    no: 'Jednostka nie jest jednostką zależną objętą skonsolidowanym sprawozdaniem finansowym.',
  },
  {
    key: 'own_shares',
    units: ['mala', 'mikro'],
    title: 'Udziały (akcje) własne',
    question: 'Czy spółka kupiła, sprzedała albo ma własne udziały (akcje)?',
    hint: 'Przyczyna nabycia, liczba i wartość nominalna, część kapitału, cena, stan na koniec roku.',
    no: 'Jednostka w roku obrotowym nie nabywała ani nie zbywała udziałów (akcji) własnych i nie posiada ich na dzień bilansowy.',
  },
]

export interface NoteAnswer {
  a: 'no' | 'yes'
  text?: string
}
export type NoteAnswers = Record<string, NoteAnswer>

export const questionsFor = (unit: EsfUnit) => NOTE_QUESTIONS.filter(q => q.units.includes(unit))

/** Pytania bez odpowiedzi („Dotyczy” bez opisu też się nie liczy). */
export const unanswered = (unit: EsfUnit, answers: NoteAnswers): NoteQuestion[] =>
  questionsFor(unit).filter(q => {
    const a = answers[q.key]
    return !a || (a.a === 'yes' && !a.text?.trim())
  })

/** Pozycje „Dodatkowe informacje i objaśnienia” do pliku. */
export function buildNotes(
  unit: EsfUnit,
  answers: NoteAnswers,
  employment: number,
  extra: string,
): { title?: string; text: string }[] {
  const out: { title?: string; text: string }[] = []
  for (const q of questionsFor(unit)) {
    const a = answers[q.key]
    if (a) out.push({ title: q.title, text: a.a === 'yes' ? (a.text ?? '').trim() : q.no })
  }
  if (unit === 'mala')
    out.push({
      title: 'Przeciętne zatrudnienie',
      text: `Przeciętne zatrudnienie w roku obrotowym wyniosło ${round2(employment).toString().replace('.', ',')} etatu.`,
    })
  for (const t of extra.split(/\n{2,}/)) if (t.trim()) out.push({ text: t.trim() })
  return out.filter(n => n.text)
}

/** Odpowiedzi sprzeczne z bilansem – tylko ostrzeżenie. */
export function noteConflicts(unit: EsfUnit, answers: NoteAnswers, cur: Statements): string[] {
  const v = (k: string) => cur.balance.find(b => b.key === k)?.value ?? 0
  const no = (k: string) => answers[k]?.a === 'no' && questionsFor(unit).some(q => q.key === k)
  const out: string[] = []
  if (no('assets') && [v('AA.I'), v('AA.II'), v('AA.IV')].some(x => Math.abs(x) >= 0.01))
    out.push('W bilansie są aktywa trwałe, a przy „Zmiany wartości aktywów trwałych” zaznaczono „Nie dotyczy”.')
  if (no('own_shares') && Math.abs(v('AD')) >= 0.01)
    out.push('W bilansie są udziały własne, a przy „Udziały (akcje) własne” zaznaczono „Nie dotyczy”.')
  return out
}

const zl = (n: number) =>
  round2(n)
    .toFixed(2)
    .replace('.', ',')
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' грн'

/** Stan, zwiększenia i zmniejszenia aktywów trwałych z obrotów kont – punkt wyjścia do opisu. */
export function assetMovements(lines: LedgerLine[]): string {
  const rows = [
    { acc: '010', label: 'Środki trwałe – wartość brutto', side: 'Wn' },
    { acc: '071', label: 'Środki trwałe – umorzenie', side: 'Ma' },
    { acc: '020', label: 'Wartości niematerialne i prawne – wartość brutto', side: 'Wn' },
    { acc: '072', label: 'Wartości niematerialne i prawne – umorzenie', side: 'Ma' },
    { acc: '080', label: 'Środki trwałe w budowie', side: 'Wn' },
  ] as const
  const out: string[] = []
  for (const r of rows) {
    let open = 0
    let up = 0
    let down = 0
    for (const l of lines) {
      if (synthetic(l.account_number) !== r.acc || l.journal === 'ZAM') continue
      const plus = l.side === r.side
      if (l.journal === 'BO') open += plus ? l.amount : -l.amount
      // storno czerwone (kwota ujemna) zmniejsza obrót tej samej strony
      else if (plus) up += l.amount
      else down += l.amount
    }
    if ([open, up, down].every(x => Math.abs(x) < 0.005)) continue
    out.push(
      `${r.label}: stan na początek roku ${zl(open)}, zwiększenia ${zl(up)}, zmniejszenia ${zl(down)}, stan na koniec roku ${zl(open + up - down)}.`,
    )
  }
  return out.join('\n')
}

const LIMITS = { mikro: [2_000_000, 4_000_000, 10], mala: [33_000_000, 66_000_000, 50] } as const

/** Czy rok przekracza co najmniej dwa z trzech limitów (suma aktywów, przychody netto ze sprzedaży, etaty). */
export function overLimit(unit: EsfUnit, s: Statements, employment: number): boolean {
  const v = (k: string) => s.pl.find(p => p.key === k)?.value ?? 0
  const vals = [s.assets, v('A.I') + v('A.IV'), employment]
  return vals.filter((x, i) => x > LIMITS[unit][i]).length >= 2
}

export interface StatementForm {
  unit: EsfUnit
  intro: EsfIntro
  preparedAt: string | null
  answers: NoteAnswers
  /** własne akapity poza listą pytań */
  extra: string
}

export function cleanStatement(v: unknown): StatementForm {
  const o = (v ?? {}) as Partial<StatementForm>
  const unit: EsfUnit = o.unit === 'mikro' ? 'mikro' : 'mala'
  const d = unit === 'mikro' ? DEFAULT_INTRO_MIKRO : DEFAULT_INTRO
  const i = (o.intro ?? {}) as Partial<EsfIntro>
  const s = (x: unknown, def: string) => (typeof x === 'string' ? x.slice(0, 3500) : def)
  const opt = (x: unknown) => (typeof x === 'string' && x.trim() ? x.slice(0, 3500) : null)
  const answers: NoteAnswers = {}
  for (const q of NOTE_QUESTIONS) {
    const a = o.answers?.[q.key]
    if (a?.a !== 'yes' && a?.a !== 'no') continue
    answers[q.key] = { a: a.a, ...(typeof a.text === 'string' && a.text ? { text: a.text.slice(0, 20_000) } : {}) }
  }
  return {
    unit,
    intro: {
      simplifications: s(i.simplifications, d.simplifications),
      valuation: s(i.valuation, d.valuation),
      result: s(i.result, d.result),
      statements: s(i.statements, d.statements),
      other: opt(i.other),
      employment: Math.min(1e6, Math.max(0, Number(i.employment) || 0)),
      audited: !!i.audited,
      goingConcern: i.goingConcern !== false,
      threats: opt(i.threats),
    },
    preparedAt: /^\d{4}-\d{2}-\d{2}$/.test(String(o.preparedAt ?? '')) ? o.preparedAt! : null,
    answers,
    extra: typeof o.extra === 'string' ? o.extra.slice(0, 20_000) : '',
  }
}
