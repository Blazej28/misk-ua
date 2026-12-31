import { APP_LOCALE } from '@/lib/country'
import { retirementLimits } from '@/lib/personal/ike-ikze'
import { scaleTax } from '@/lib/pit/advances'
import { pitParams } from '@/lib/pit/params'
import { socialZus, zusParams, type ZusVariant } from '@/lib/settlement/zus'
import { compareTaxForms, type CompareInput, type CompareOption, type CompareResult } from '@/lib/tax-form-compare'
import { buildReview, reviewSummary } from '@/lib/tax-form-review/core'
import type { SoleZooCompare } from '@/lib/tax-form-sole-zoo'
import { COMPANY_TAX_FORM_LABELS, type CompanyTaxForm, type LegalForm } from '@/lib/tax-forms'
import { round2 } from '@/lib/utils'

/**
 * „Jak mogę płacić mniej podatków?” – co warto sprawdzić w tej firmie (funkcje czyste, bez bazy).
 *
 * Kwoty liczy ten plik, MiSKa tylko je tłumaczy. Każda wskazówka ma podstawę prawną (sprawdzoną w tekstach
 * jednolitych z API Sejmu 30.12.2026) i trafia do jednej z trzech grup:
 * - policzone: kwota z danych firmy,
 * - do_sprawdzenia: zależy od czegoś, czego nie ma w danych,
 * - uwaga: czego nie robić, żeby oszczędność nie skończyła się dopłatą.
 */

export type TipKind = 'policzone' | 'do_sprawdzenia' | 'uwaga'

export interface SavingTip {
  id: string
  kind: TipKind
  title: string
  text: string
  /** Ile zł mniej (rocznie albo jednorazowo, patrz `once`); null = nie da się policzyć z danych */
  saving: number | null
  once?: boolean
  basis: string
  link?: string
}

export interface SavingsFacts {
  /** RRRR-MM-DD */
  today: string
  legalForm: LegalForm | null
  taxForm: CompanyTaxForm
  /** stawka ryczałtu znana z danych firmy albo z PKD; false = porównanie na przyjętej 8,5% */
  ryczaltRateKnown: boolean
  pkd: string[]
  vatPayer: boolean
  result: CompareResult
  months: number
  soleZoo: SoleZooCompare | null
  /** ustawienia ZUS właściciela; null = nie dotyczy (spółka) albo nie udało się odczytać */
  zus: { variant: ZusVariant; sickness: boolean; baseOverride: number | null } | null
  /** wydatki z konta bez faktury z 12 miesięcy; null = brak dostępu do wyciągów albo błąd */
  uncovered: { count: number; sum: number; top: { name: string; sum: number }[] } | null
  /** zdjęcia faktur i paragonów, które czekają na zatwierdzenie */
  drafts: number | null
  /** firmowe auta osobowe bez zgłoszenia VAT-26 (numery rejestracyjne) */
  carsHalfVat: string[]
  privateCars: number
  /** osoby na umowie o pracę */
  employees: number | null
  /** niezapłacone faktury sprzedaży, od których można odzyskać VAT */
  badDebts: { count: number; vat: number } | null
}

/** Odpowiedzi właściciela z rozmowy. undefined/null = jeszcze nie padły. */
export interface SavingsAnswers {
  /** roczny dochód małżonka po kosztach i składkach społecznych */
  spouseIncome?: number | null
  children?: number | null
}

export interface SavingsReport {
  summary: string
  /** podatek i składka zdrowotna mniej od każdego 1000 zł netto kosztu; null = brak danych */
  per1000: number | null
  tips: SavingTip[]
  questions: string[]
}

const zl = (n: number) => `${Math.round(n).toLocaleString(APP_LOCALE)} zł`.replace(/\s/g, ' ')
const PIT_FORMS: CompanyTaxForm[] = ['skala', 'liniowy', 'ryczalt']
const CIT_FORMS: CompanyTaxForm[] = ['cit_9', 'cit_19', 'estonski_cit']
/** Mniejszych kwot nie pokazujemy jako oszczędności */
const MIN_TIP = 100

/** Ulga na dzieci za cały rok (art. 27f ust. 2 ustawy o PIT). */
export function childRelief(children: number): number {
  const perMonth = [92.67, 92.67, 166.67]
  let year = 0
  for (let i = 0; i < Math.floor(children); i++) year += 12 * (perMonth[i] ?? 225)
  return round2(year)
}

/**
 * O ile zmienia się podatek całej rodziny w danej formie dzięki wspólnemu rozliczeniu i uldze na dzieci
 * (liczba ujemna = mniej). Poza skalą wspólnego rozliczenia nie ma, a ulgę może odliczyć tylko małżonek na skali.
 */
export function familyDelta(
  form: CompareOption['key'],
  base: number,
  a: SavingsAnswers,
  p = pitParams(new Date().getFullYear()),
): number {
  const known = a.spouseIncome != null
  const spouse = Math.max(0, a.spouseIncome ?? 0)
  const children = Math.max(0, Math.floor(a.children ?? 0))
  // Jedno dziecko: limit dochodu 112 000 zł w małżeństwie, 56 000 zł bez ślubu (art. 27f ust. 2 pkt 1)
  const relief = children === 1 && base + spouse > (known ? 112_000 : 56_000) ? 0 : childRelief(children)
  const own = scaleTax(base, p)
  const other = scaleTax(spouse, p)
  if (form !== 'skala') return 0 - Math.min(relief, known ? other : 0)
  const together = known ? Math.min(own + other, 2 * scaleTax((base + spouse) / 2, p)) : own
  return Math.max(0, together - relief) - own - other
}

/** Porównanie form z uwzględnieniem rodziny (tylko gdy padły odpowiedzi). */
export function withFamily(r: CompareResult, a: SavingsAnswers): CompareResult {
  if (a.spouseIncome == null && !a.children) return r
  const p = pitParams(r.input.year)
  const base = Math.max(0, r.input.revenue - r.input.costs - r.input.social)
  const options = r.options.map(o => {
    if (!(PIT_FORMS as string[]).includes(o.key)) return o
    const d = Math.round(familyDelta(o.key, base, a, p))
    return { ...o, incomeTax: o.incomeTax + d, total: o.total + d, net: o.net - d }
  })
  return { ...r, options, best: bestOf(options) }
}

function bestOf(options: CompareOption[]): CompareOption['key'] | null {
  const usable = options.filter(o => o.available)
  return usable.length ? usable.reduce((x, y) => (y.total < x.total ? y : x)).key : null
}

const only = (r: CompareResult, keep: (o: CompareOption) => boolean): CompareResult => {
  const options = r.options.filter(keep)
  return { ...r, options, best: bestOf(options) }
}

/** Rok, na który da się jeszcze wybrać formę (oświadczenie zwykle do 20 lutego). */
export function formChoiceYear(today: string): number {
  const [y, m, d] = today.split('-').map(Number)
  return m === 1 || (m === 2 && d <= 20) ? y : y + 1
}

export function buildSavings(f: SavingsFacts, answers: SavingsAnswers = {}): SavingsReport {
  const i: CompareInput = f.result.input
  const form = f.taxForm
  const year = i.year
  const pit = PIT_FORMS.includes(form)
  const cit = CIT_FORMS.includes(form)
  // Spółka cywilna, jawna, partnerska: podatek i ZUS płaci każdy wspólnik osobno, więc kwot dla całej firmy nie liczymy
  const jdg = f.legalForm === 'jdg' || (f.legalForm === null && !cit)
  const partners = pit && !jdg
  const hasData = i.revenue > 0
  const costForm = form === 'skala' || form === 'liniowy' || form === 'cit_9' || form === 'cit_19'

  const optionWith = (change: Partial<CompareInput>) =>
    compareTaxForms({ ...i, ...change }).options.find(o => o.key === form) ?? null
  const now = optionWith({})
  /** Ile więcej zostaje właścicielowi po zmianie składek (mniejsza składka = trochę większy podatek). */
  const netGain = (change: Partial<CompareInput>) => {
    const after = optionWith(change)
    return now && after ? Math.round(after.net - now.net) : 0
  }

  const calc: SavingTip[] = []
  const check: SavingTip[] = []
  const warn: SavingTip[] = []
  const questions: string[] = []

  // 1. Forma opodatkowania
  // Bez formy prawnej porównanie zawiera też CIT – firmie na PIT go nie proponujemy
  let compared = f.legalForm === null && !cit ? only(f.result, o => !(CIT_FORMS as string[]).includes(o.key)) : f.result
  if (jdg) compared = withFamily(compared, answers)
  // Estoński CIT ma warunki (zatrudnienie, wspólnicy), więc sam nie wygrywa porównania – jest osobną wskazówką
  if (form !== 'estonski_cit') compared = only(compared, o => o.key !== 'estonski_cit')
  // Bez znanej stawki ryczałt nie wygrywa porównania: przyjęte 8,5% dałoby zmyśloną oszczędność
  const guessedRyczalt = form !== 'ryczalt' && !f.ryczaltRateKnown
  if (guessedRyczalt) compared = only(compared, o => o.key !== 'ryczalt')
  const review = buildReview({
    result: compared,
    currentForm: form,
    currentRyczaltRate: i.ryczaltRate,
    monthsWithData: f.months,
  })
  const summary = partners
    ? 'Podatek i ZUS płaci osobno każdy wspólnik, więc MiSKa nie liczy tu kwot dla całej spółki. Porównanie form zrobi księgowa dla udziału każdego wspólnika.'
    : reviewSummary(review)
  const choice = formChoiceYear(f.today)
  if (!partners && hasData && (review.verdict === 'zmiana' || review.verdict === 'brak_formy')) {
    const notes: string[] = []
    if (review.recommended_form === 'ryczalt') {
      notes.push('Na ryczałcie koszty nie obniżają podatku.')
      notes.push('Stawka zależy od faktycznych usług, księgowa musi ją potwierdzić.')
    }
    if (review.recommended_form === 'liniowy' || review.recommended_form === 'ryczalt')
      notes.push(
        'Odpada wspólne rozliczenie z małżonkiem i ulga na dzieci z tej działalności, a przy tych samych usługach dla byłego lub obecnego pracodawcy ta forma może być niedostępna.',
      )
    calc.push({
      id: 'forma',
      kind: 'policzone',
      title: `Inna forma opodatkowania: ${review.recommended_label}`,
      text: [
        cit
          ? ''
          : `Formy nie zmienia się w środku roku: na ${choice} r. oświadczenie składa się do 20. dnia miesiąca po miesiącu pierwszego przychodu (zwykle do 20 lutego).`,
        ...notes,
      ]
        .filter(Boolean)
        .join(' '),
      saving: review.verdict === 'zmiana' ? review.savings : null,
      basis: cit ? 'art. 19 ust. 1 ustawy o CIT' : 'art. 9a ust. 2 ustawy o PIT, art. 9 ust. 1 ustawy o ryczałcie',
    })
  }
  if (jdg && guessedRyczalt && hasData && now) {
    const at = (ryczaltRate: number) =>
      compareTaxForms({ ...i, ryczaltRate }).options.find(o => o.key === 'ryczalt' && o.available)?.total
    const [low, high] = [at(8.5), at(12)]
    if (low != null && high != null && low < now.total)
      check.push({
        id: 'ryczalt',
        kind: 'do_sprawdzenia',
        title: 'Ryczałt od przychodów',
        text: `W danych firmy nie ma stawki ryczałtu. Dla porównania podatek ze składką zdrowotną rocznie: teraz ${zl(now.total)}, na ryczałcie 8,5% ${zl(low)}, na ryczałcie 12% ${zl(high)}. Stawkę ustala księgowa według faktycznych usług. Na ryczałcie koszty nie obniżają podatku.`,
        saving: null,
        basis: 'art. 9 ust. 1 i art. 12 ustawy o ryczałcie',
      })
  }
  if (jdg && f.soleZoo?.verdict === 'spolka') {
    calc.push({
      id: 'spolka_zoo',
      kind: 'policzone',
      title: 'Przejście z JDG na spółkę z o.o.',
      text: `Przy obecnych kwotach w spółce (${f.soleZoo.spolka.label}) zostaje rocznie ok. ${zl(f.soleZoo.difference)} więcej, już po wypłacie zysku, ZUS jedynego wspólnika i droższej księgowości (przyjęto ${zl(f.soleZoo.extraCosts)}). To duża zmiana: inne zasady wypłaty pieniędzy, pełna księgowość, KRS.`,
      saving: Math.round(f.soleZoo.difference),
      basis: 'art. 19 ust. 1 pkt 2 ustawy o CIT, art. 8 ust. 6 pkt 4 ustawy o systemie ubezpieczeń społecznych',
    })
  }
  if (cit && form !== 'estonski_cit' && hasData) {
    const est = f.result.options.find(o => o.key === 'estonski_cit' && o.available)
    const cur = f.result.options.find(o => o.key === form)
    if (est && cur && cur.total - est.total >= 1000)
      check.push({
        id: 'estonski',
        kind: 'do_sprawdzenia',
        title: 'Estoński CIT',
        text: `Gdy spółka spełni warunki, przy wypłacie całego zysku podatku jest ok. ${zl(cur.total - est.total)} mniej rocznie, a od zysku zostawionego w spółce podatku na razie nie ma. Warunki m.in.: wspólnicy tylko osoby fizyczne, co najmniej 3 osoby na etacie poza wspólnikami (mały podatnik w pierwszym roku 1, nowa spółka ma czas na zatrudnianie), ograniczone przychody pasywne.${f.employees != null ? ` W MiSK na umowie o pracę: ${f.employees}.` : ''} Uwaga na „ukryte zyski”: świadczenia dla wspólników są opodatkowane.`,
        saving: null,
        basis: 'art. 28j i 28m ustawy o CIT',
      })
  }

  // 2. Koszty bez dokumentu
  const more = hasData && !partners ? optionWith({ costs: i.costs + 1000 }) : null
  const per1000 =
    form === 'ryczalt' || form === 'karta_podatkowa' || form === 'estonski_cit'
      ? 0
      : now && more
        ? Math.max(0, now.incomeTax + now.health - more.incomeTax - more.health)
        : null
  const vatPart = f.vatPayer ? ' Do tego VAT z faktury (przy 23% to 230 zł), jeśli zakup służy sprzedaży z VAT.' : ''
  const effect =
    form === 'ryczalt'
      ? `Na ryczałcie koszty nie obniżają podatku dochodowego.${f.vatPayer ? ' Faktury warto zbierać dla VAT do odliczenia (przy 1000 zł netto i 23% to 230 zł).' : ' Firma nie rozlicza VAT, więc dodatkowe faktury nie dają oszczędności.'}`
      : form === 'karta_podatkowa'
        ? 'Na karcie podatkowej koszty nie obniżają podatku.'
        : form === 'estonski_cit'
          ? `W estońskim CIT koszt nie obniża podatku od razu, tylko zysk do wypłaty.${vatPart}`
          : per1000 != null
            ? `Każde 1000 zł netto prawdziwego kosztu to ok. ${zl(per1000)} mniej podatku${pit ? ' i składki zdrowotnej' : ''}.${vatPart}`
            : `Koszt obniża dochód, od którego liczy się podatek.${vatPart}`
  const useful = costForm || form === 'not_set' || f.vatPayer
  if (f.uncovered && f.uncovered.count > 0 && useful) {
    const top = f.uncovered.top.map(t => `${t.name} ${zl(t.sum)}`).join(', ')
    check.push({
      id: 'wydatki_bez_faktury',
      kind: 'do_sprawdzenia',
      title: 'Wydatki z konta firmy bez faktury',
      text: `Z ostatnich 12 miesięcy: ${f.uncovered.count} na razem ${zl(f.uncovered.sum)}${top ? ` (najwięcej: ${top})` : ''}. Te, które są firmowe, potrzebują faktury na firmę. Prywatne i takie, których nie da się udokumentować, zostają poza kosztami. ${effect}`,
      saving: null,
      basis: 'art. 22 ust. 1 ustawy o PIT, art. 15 ust. 1 ustawy o CIT, art. 86 ust. 1 ustawy o VAT',
      link: '/invoices/bank?filter=uncovered',
    })
  } else if (!useful) {
    check.push({
      id: 'koszty',
      kind: 'do_sprawdzenia',
      title: 'Dodatkowe koszty przy tej formie',
      text: effect,
      saving: null,
      basis: 'art. 6 ust. 1 ustawy o ryczałcie',
    })
  } else {
    check.push({
      id: 'koszty',
      kind: 'do_sprawdzenia',
      title: 'Koszty, o których łatwo zapomnieć',
      text: `Telefon, internet, programy, szkolenia, narzędzia, paliwo i serwis auta, opłaty bankowe, część mieszkania używana na biuro. Tylko to, co naprawdę służy firmie. ${effect}`,
      saving: null,
      basis: 'art. 22 ust. 1 ustawy o PIT, art. 15 ust. 1 ustawy o CIT',
    })
  }
  if (f.drafts)
    check.push({
      id: 'zdjecia',
      kind: 'do_sprawdzenia',
      title: 'Zdjęcia faktur i paragonów czekają na zatwierdzenie',
      text: `Czeka: ${f.drafts}. Dopóki nikt ich nie zatwierdzi, nie ma ich w kosztach.`,
      saving: null,
      basis: 'art. 22 ust. 1 ustawy o PIT, art. 15 ust. 1 ustawy o CIT',
      link: '/invoices?tab=purchases',
    })

  // 3. Odzyskanie VAT od niezapłaconych faktur
  if (f.vatPayer && f.badDebts && f.badDebts.vat >= 1)
    calc.push({
      id: 'zle_dlugi',
      kind: 'policzone',
      title: 'VAT od faktur, za które klient nie zapłacił',
      text: `Faktury niezapłacone ponad 90 dni po terminie: ${f.badDebts.count}. VAT do odzyskania: ${zl(f.badDebts.vat)}. Gdy klient potem zapłaci, ten VAT się oddaje. Podobna ulga jest w podatku dochodowym.`,
      saving: Math.round(f.badDebts.vat),
      once: true,
      basis: 'art. 89a ustawy o VAT, art. 26i ustawy o PIT, art. 18f ustawy o CIT',
      link: '/invoices/vat/informacje',
    })

  // 4. ZUS i IKZE właściciela
  if (jdg && f.zus && hasData && now) {
    const p = zusParams(year)
    const { variant, sickness, baseOverride } = f.zus
    const full = socialZus({ variant, sickness, baseOverride }, p)
    const zusYear = Number(f.today.slice(5, 7)) === 1 ? year : year + 1
    if (variant === 'duzy' && !baseOverride && i.revenue <= 120_000 && f.months > 0) {
      const income = form === 'ryczalt' ? i.revenue * 0.5 : Math.max(0, i.revenue - i.costs)
      const base = Math.min(p.bigBase, Math.max(p.prefBase, round2((income / 12) * 0.5)))
      const low = socialZus({ variant, sickness, baseOverride: base }, p)
      const saving = netGain({ social: low.social * 12, laborFund: low.fp * 12 })
      if (saving >= MIN_TIP)
        calc.push({
          id: 'maly_zus_plus',
          kind: 'policzone',
          title: 'Mały ZUS plus',
          text: `Przychód mieści się w limicie 120 000 zł, więc składki społeczne mogą być liczone od dochodu: ok. ${zl(low.social)} zamiast ${zl(full.social)} miesięcznie. Zgłoszenie na ${zusYear} r. do 31 stycznia. Przysługuje najwyżej 36 miesięcy w ciągu 60, nie dla usług dla byłego pracodawcy. Niższa składka to też niższa emerytura i zasiłki.`,
          saving,
          basis: 'art. 18c ustawy o systemie ubezpieczeń społecznych',
        })
    }
    if (full.social > 0 && (f.employees ?? 0) < 10) {
      const month = full.social - full.fp
      const saving = netGain({ social: Math.max(0, i.social - month) })
      if (saving >= MIN_TIP)
        calc.push({
          id: 'wakacje_skladkowe',
          kind: 'policzone',
          title: 'Wakacje składkowe',
          text: `Raz w roku można nie płacić składek społecznych za jeden wybrany miesiąc (ok. ${zl(month)}, po zmianie podatku zostaje ok. ${zl(saving)}). Trzeba złożyć wniosek w ZUS w miesiącu przed tym miesiącem. Warunki: najwyżej 10 ubezpieczonych, przychód do 2 mln euro, bez tych samych usług dla byłego pracodawcy. Jeśli w tym roku już były, ta kwota odpada.`,
          saving,
          basis: 'art. 17a i 17b ustawy o systemie ubezpieczeń społecznych',
        })
    }
  }
  if (jdg && pit && hasData && now && now.incomeTax > 0) {
    const limit = retirementLimits(year).ikzeBusiness
    const base = Math.max(0, i.revenue - i.costs - i.social)
    const pp = pitParams(year)
    const saving = Math.min(
      now.incomeTax,
      form === 'skala'
        ? scaleTax(base, pp) - scaleTax(Math.max(0, base - limit), pp)
        : limit * (form === 'liniowy' ? pp.linearRate : (i.ryczaltRate ?? 8.5) / 100),
    )
    if (saving >= MIN_TIP)
      calc.push({
        id: 'ikze',
        kind: 'policzone',
        title: 'Wpłata na IKZE (prywatna emerytura)',
        text: `Wpłatę do ${zl(limit)} w ${year} r. odlicza się w rocznym zeznaniu, przy pełnej wpłacie podatek jest o ok. ${zl(saving)} niższy. Pieniądze muszą wpłynąć do 31 grudnia. To Twoje oszczędności, ale zamrożone: wypłata po 65. roku życia z podatkiem 10%, wcześniejsza jest opodatkowana jak zwykły dochód.`,
        saving: Math.round(saving),
        basis: 'art. 26 ust. 1 pkt 2b ustawy o PIT, art. 11 ust. 1 ustawy o ryczałcie',
      })
  }

  // 5. Rodzina (tylko skala)
  if (jdg && form === 'skala' && hasData && (answers.spouseIncome != null || answers.children)) {
    const base = Math.max(0, i.revenue - i.costs - i.social)
    const p = pitParams(year)
    const both = Math.round(-familyDelta('skala', base, answers, p))
    if (both >= MIN_TIP)
      calc.push({
        id: 'rodzina',
        kind: 'policzone',
        title: 'Wspólne rozliczenie z małżonkiem i ulga na dzieci',
        text: `Dla podanego dochodu małżonka i liczby dzieci to ok. ${zl(both)} mniej podatku w roku, jeśli jeszcze z tego nie korzystacie. Odlicza się w rocznym zeznaniu.`,
        saving: both,
        basis: 'art. 6 ust. 2 i art. 27f ustawy o PIT',
      })
  }

  // 6. Auta
  if (f.vatPayer && f.carsHalfVat.length)
    check.push({
      id: 'auta_vat',
      kind: 'do_sprawdzenia',
      title: 'Auta osobowe z połową VAT',
      text: `Bez zgłoszenia VAT-26 w MiSK: ${f.carsHalfVat.slice(0, 5).join(', ')}. Od takiego auta odlicza się 50% VAT${costForm ? ' i 75% kosztów paliwa oraz serwisu' : ''}. Auto używane wyłącznie w firmie, ze zgłoszeniem VAT-26, regulaminem i ewidencją przebiegu daje 100%. Nie zgłaszaj auta, którym ktoś jeździ też prywatnie, bo grozi za to sankcja.`,
      saving: null,
      basis: 'art. 86a ustawy o VAT, art. 23 ust. 1 pkt 46a ustawy o PIT, art. 16 ust. 1 pkt 51 ustawy o CIT',
      link: '/client/vehicles',
    })
  if (costForm && pit && !f.carsHalfVat.length && !f.privateCars)
    check.push({
      id: 'auto_prywatne',
      kind: 'do_sprawdzenia',
      title: 'Prywatne auto używane też w firmie',
      text: `W kosztach jest 20% wydatków na paliwo, serwis i ubezpieczenie takiego auta${f.vatPayer ? ', a VAT odlicza się w połowie' : ''}. Potrzebne są faktury na firmę.`,
      saving: null,
      basis: 'art. 23 ust. 1 pkt 46 ustawy o PIT',
    })

  // 7. Większe zakupy, strata, rodzina w firmie, ulgi branżowe
  if (costForm) {
    check.push({
      id: 'amortyzacja_jednorazowa',
      kind: 'do_sprawdzenia',
      title: 'Planowany sprzęt od razu w koszty',
      text: 'Mały podatnik i firma w pierwszym roku mogą odpisać jednorazowo maszyny i sprzęt do 50 000 euro rocznie (bez aut osobowych), a fabrycznie nowe maszyny każda firma do 100 000 zł. Opłaca się tylko, gdy sprzęt i tak jest potrzebny.',
      saving: null,
      basis: 'art. 22k ust. 7 i 14 ustawy o PIT, art. 16k ust. 7 i 14 ustawy o CIT',
    })
    check.push({
      id: 'strata',
      kind: 'do_sprawdzenia',
      title: 'Strata z poprzednich lat',
      text: 'Stratę odlicza się od dochodu przez 5 kolejnych lat: do 50% rocznie albo raz całość do 5 mln zł. Warto sprawdzić, czy jest już odliczona.',
      saving: null,
      basis: 'art. 9 ust. 3 ustawy o PIT, art. 7 ust. 5 ustawy o CIT',
    })
  }
  if (jdg && costForm)
    check.push({
      id: 'malzonek_w_firmie',
      kind: 'do_sprawdzenia',
      title: 'Wynagrodzenie małżonka, który naprawdę pracuje w firmie',
      text: 'Pensja małżonka lub dzieci za faktyczną pracę jest kosztem. Dochodzą składki ZUS, więc trzeba policzyć całość.',
      saving: null,
      basis: 'art. 23 ust. 1 pkt 10 ustawy o PIT',
    })
  if (costForm && f.pkd.some(c => /^(58\.?2|62|63|71|72|26|27|28)/.test(c.trim())))
    check.push({
      id: 'br_ipbox',
      kind: 'do_sprawdzenia',
      title: 'Ulga na badania i rozwój, IP Box 5%',
      text: 'PKD firmy pasuje do tworzenia oprogramowania albo prac technicznych. Koszty prac rozwojowych można odliczyć drugi raz, a dochód z własnego oprogramowania może mieć stawkę 5%. Wymaga osobnej ewidencji, dobrze mieć interpretację podatkową.',
      saving: null,
      basis: 'art. 26e i 30ca ustawy o PIT, art. 18d i 24d ustawy o CIT',
    })
  if (cit) {
    if (form !== 'estonski_cit')
      check.push({
        id: 'zysk_w_spolce',
        kind: 'do_sprawdzenia',
        title: 'Zysk zostawiony w spółce albo dopłaty wspólników',
        text: 'Od zysku przekazanego na kapitał zapasowy lub rezerwowy i od dopłat nalicza się koszt „jak odsetki” (najwyżej 250 000 zł rocznie), bez faktycznej wypłaty. Pieniędzy nie można zabrać przez 3 lata.',
        saving: null,
        basis: 'art. 15cb ustawy o CIT',
      })
    check.push({
      id: 'wyplaty_wspolnika',
      kind: 'do_sprawdzenia',
      title: 'Jak właściciel dostaje pieniądze ze spółki',
      text: `Dywidenda jest z zysku już opodatkowanego. Wynagrodzenie za faktyczną pracę lub funkcję w zarządzie albo czynsz za lokal wynajęty spółce to dla spółki zwykle koszt. Kwoty muszą być rynkowe i udokumentowane.${form === 'estonski_cit' ? ' W estońskim CIT część takich wypłat to ukryty zysk z podatkiem.' : ''}`,
      saving: null,
      basis: `art. 15 ust. 1, art. 16 ust. 1 pkt 38${form === 'estonski_cit' ? ' i art. 28m' : ''} ustawy o CIT`,
    })
  }

  // 8. Czego nie robić
  warn.push({
    id: 'prywatne_zakupy',
    kind: 'uwaga',
    title: 'Bez prywatnych zakupów w kosztach',
    text: 'Koszt musi mieć związek z przychodem firmy. Prywatne zakupy, ubrania na co dzień i kolacje reprezentacyjne nie są kosztem, a przy kontroli wracają z odsetkami. Wydatek 1000 zł nigdy nie oszczędza 1000 zł, więc kupowanie „dla kosztów” się nie opłaca.',
    saving: null,
    basis:
      'art. 22 ust. 1 oraz art. 23 ust. 1 pkt 23 i 49 ustawy o PIT, art. 15 ust. 1 oraz art. 16 ust. 1 pkt 28 ustawy o CIT',
  })
  if (costForm || f.vatPayer)
    warn.push({
      id: 'paragony',
      kind: 'uwaga',
      title: 'Paragony',
      text:
        f.today < '2027-01-01'
          ? 'Do 31.12.2026 paragon z NIP firmy do 450 zł brutto jest fakturą. Od 1.01.2027 już nie: przy zakupie trzeba poprosić o fakturę na NIP firmy, przyjdzie przez KSeF. Zwykły paragon bez NIP nie daje VAT, a kosztem jest tylko w wyjątkach.'
          : 'Od 1.01.2027 paragon z NIP nie jest już fakturą. Przy zakupie trzeba od razu poprosić o fakturę na NIP firmy, przyjdzie przez KSeF. Paragon bez NIP nie daje VAT, a kosztem jest tylko w wyjątkach.',
      saving: null,
      basis: 'art. 106e ust. 5 pkt 3 i art. 145n ustawy o VAT',
    })
  if (costForm)
    warn.push({
      id: 'platnosci',
      kind: 'uwaga',
      title: 'Zapłata ponad 15 000 zł',
      // Od faktur z 2027 r. koszt zabiera tylko gotówka (Dz.U. 2026 poz. 1371, art. 3 ust. 2)
      text: 'Transakcja z firmą ponad 15 000 zł zapłacona gotówką wypada z kosztów. Przelew na konto spoza białej listy zabiera koszt tylko przy fakturach wystawionych do 31.12.2026, ale nadal grozi odpowiedzialnością za VAT sprzedawcy.',
      saving: null,
      basis: 'art. 22p ustawy o PIT, art. 15d ustawy o CIT',
    })
  if (f.vatPayer)
    warn.push({
      id: 'hotele',
      kind: 'uwaga',
      title: 'Hotele i restauracje',
      text: 'Od noclegów i gastronomii nie odlicza się VAT, także w podróży służbowej.',
      saving: null,
      basis: 'art. 88 ust. 1 pkt 4 ustawy o VAT',
    })

  // 9. Pytania do właściciela (MiSKa zadaje je po jednym)
  if (!hasData || (f.months < 12 && !partners))
    questions.push(
      `W księdze są dane z ${f.months} z 12 miesięcy. Jaki przychód i jakie koszty przewidujesz na cały rok?`,
    )
  if (jdg && !cit) {
    if (answers.spouseIncome == null)
      questions.push('Czy rozliczasz się z małżonkiem i jaki jest mniej więcej jego roczny dochód?')
    if (answers.children == null) questions.push('Ile masz dzieci na utrzymaniu?')
    if (f.zus?.variant !== 'brak')
      questions.push(
        'Czy masz też etat z pensją co najmniej minimalną? Wtedy składek społecznych z firmy płacić nie trzeba.',
      )
  }
  if (costForm) {
    if (!f.carsHalfVat.length && !f.privateCars) questions.push('Czy jeździsz w sprawach firmy prywatnym autem?')
    if (pit) questions.push('Czy pracujesz z domu i masz wydzielone miejsce do pracy?')
    questions.push('Czy planujesz w najbliższym czasie większy zakup, np. sprzęt, maszynę albo auto?')
  }
  if (cit) questions.push('Czy zysk ma zostać w spółce, czy chcesz go wypłacać?')

  calc.sort((a, b) => (b.saving ?? 0) - (a.saving ?? 0))
  return { summary, per1000, tips: [...calc, ...check, ...warn], questions }
}

const KIND_TITLES: Record<TipKind, string> = {
  policzone: 'POLICZONE Z DANYCH FIRMY',
  do_sprawdzenia: 'DO SPRAWDZENIA',
  uwaga: 'UWAGA',
}

/** Wynik dla modelu: gotowe kwoty i teksty, bez miejsca na własne wyliczenia. */
export function savingsText(f: SavingsFacts, r: SavingsReport): string {
  const i = f.result.input
  const lines = [
    `Forma: ${COMPANY_TAX_FORM_LABELS[f.taxForm]}. Przychód ${zl(i.revenue)}, koszty ${zl(i.costs)} (rok ${i.year}, w księdze ${f.months} z 12 mies.). Kwoty orientacyjne, nie sumuj ich, bo się nakładają.`,
    r.summary,
  ]
  for (const kind of ['policzone', 'do_sprawdzenia', 'uwaga'] as TipKind[]) {
    const tips = r.tips.filter(t => t.kind === kind)
    if (!tips.length) continue
    lines.push('', `${KIND_TITLES[kind]}:`)
    for (const t of tips)
      lines.push(
        `- ${t.title}${t.saving ? ` [ok. ${zl(t.saving)} ${t.once ? 'jednorazowo' : 'rocznie'}]` : ''}: ${t.text} Podstawa: ${t.basis}.${t.link ? ` Ekran: ${t.link}` : ''}`,
      )
  }
  if (r.questions.length)
    lines.push('', 'PYTANIA DO WŁAŚCICIELA (zadaj jedno, najważniejsze):', ...r.questions.map(q => `- ${q}`))
  return lines.join('\n')
}
