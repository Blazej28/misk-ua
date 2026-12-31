// Formy prawne firm, formy opodatkowania dochodu i formy ewidencji.
// Jedno źródło prawdy dla formularzy firm, API i migracji SQL (scripts/018-formy-opodatkowania.sql).

export type LegalForm =
  | 'jdg'
  | 'spolka_cywilna'
  | 'spolka_jawna'
  | 'spolka_partnerska'
  | 'spolka_komandytowa'
  | 'spolka_komandytowo_akcyjna'
  | 'spolka_zoo'
  | 'spolka_akcyjna'
  | 'prosta_spolka_akcyjna'
  | 'inna'

export const LEGAL_FORM_LABELS: Record<LegalForm, string> = {
  jdg: 'ФОП (фізична особа – підприємець)',
  spolka_cywilna: 'Просте товариство',
  spolka_jawna: 'Повне товариство',
  spolka_partnerska: 'Партнерське товариство',
  spolka_komandytowa: 'Командитне товариство',
  spolka_komandytowo_akcyjna: 'Командитне товариство з акціями',
  spolka_zoo: 'ТОВ',
  spolka_akcyjna: 'АТ',
  prosta_spolka_akcyjna: 'АТ (спрощене)',
  inna: 'Інша (ПП, фонд, громадська спілка, кооператив…)',
}

export const LEGAL_FORMS = Object.keys(LEGAL_FORM_LABELS) as LegalForm[]

export type CompanyTaxForm =
  'skala' | 'liniowy' | 'ryczalt' | 'karta_podatkowa' | 'cit_19' | 'cit_9' | 'estonski_cit' | 'not_set'

export const COMPANY_TAX_FORM_LABELS: Record<CompanyTaxForm, string> = {
  skala: 'Загальна система (ПДФО 18% + ВЗ 5%)',
  liniowy: 'Загальна система (ПДФО 18% + ВЗ 5%)',
  ryczalt: 'Спрощена система (єдиний податок)',
  karta_podatkowa: 'Єдиний податок, фіксована сума',
  cit_19: 'Податок на прибуток 18%',
  cit_9: 'Податок на прибуток 18%',
  estonski_cit: 'Податок на розподілений прибуток',
  not_set: 'Не вказано',
}

export const COMPANY_TAX_FORM_SHORT: Record<CompanyTaxForm, string> = {
  skala: 'Загальна система',
  liniowy: 'Загальна система',
  ryczalt: 'Єдиний податок',
  karta_podatkowa: 'Єдиний податок',
  cit_19: 'Податок на прибуток',
  cit_9: 'Податок на прибуток',
  estonski_cit: 'Податок на прибуток',
  not_set: 'Не вказано',
}

export const COMPANY_TAX_FORMS = Object.keys(COMPANY_TAX_FORM_LABELS) as CompanyTaxForm[]

const PIT_FORMS: CompanyTaxForm[] = ['skala', 'liniowy', 'ryczalt']
const CIT_FORMS: CompanyTaxForm[] = ['cit_19', 'cit_9', 'estonski_cit']

/**
 * Formy opodatkowania dostępne dla danej formy prawnej.
 * Spółki cywilne, jawne i partnerskie są transparentne: podatek płacą wspólnicy, a forma
 * dotyczy wspólników. Spółka jawna może być podatnikiem CIT (brak informacji o wspólnikach
 * albo estoński CIT). Spółki komandytowe i kapitałowe płacą CIT.
 */
export const TAX_FORMS_BY_LEGAL_FORM: Record<LegalForm, CompanyTaxForm[]> = {
  jdg: [...PIT_FORMS, 'karta_podatkowa'],
  spolka_cywilna: PIT_FORMS,
  spolka_jawna: [...PIT_FORMS, ...CIT_FORMS],
  spolka_partnerska: ['skala', 'liniowy'],
  spolka_komandytowa: CIT_FORMS,
  spolka_komandytowo_akcyjna: CIT_FORMS,
  spolka_zoo: CIT_FORMS,
  spolka_akcyjna: CIT_FORMS,
  prosta_spolka_akcyjna: CIT_FORMS,
  inna: ['cit_19', 'cit_9'],
}

export function taxFormsFor(legalForm: LegalForm | null | undefined): CompanyTaxForm[] {
  if (!legalForm || !(legalForm in TAX_FORMS_BY_LEGAL_FORM)) {
    return [...PIT_FORMS, 'karta_podatkowa', ...CIT_FORMS]
  }
  return TAX_FORMS_BY_LEGAL_FORM[legalForm]
}

/** Czy w spółce transparentnej forma dotyczy wspólników (pokazujemy podpowiedź w formularzu). */
export function isPartnerTaxed(legalForm: LegalForm | null | undefined, taxForm: CompanyTaxForm): boolean {
  return (
    (legalForm === 'spolka_cywilna' || legalForm === 'spolka_jawna' || legalForm === 'spolka_partnerska') &&
    PIT_FORMS.includes(taxForm)
  )
}

export type AccountingRecords = 'kpir' | 'ewidencja_przychodow' | 'pelna_ksiegowosc' | 'brak' | 'uepik'

export const ACCOUNTING_RECORDS_LABELS: Record<AccountingRecords, string> = {
  kpir: 'Книга обліку доходів і витрат',
  ewidencja_przychodow: 'Облік доходів (єдиний податок)',
  pelna_ksiegowosc: 'Повний бухгалтерський облік',
  brak: 'Без обліку',
  uepik: 'Спрощений облік (неприбуткова організація)',
}

export const ACCOUNTING_RECORDS = Object.keys(ACCOUNTING_RECORDS_LABELS) as AccountingRecords[]

const CAPITAL_OR_CIT: LegalForm[] = [
  // Повне товариство в Україні – юридична особа
  'spolka_jawna',
  'spolka_komandytowa',
  'spolka_komandytowo_akcyjna',
  'spolka_zoo',
  'spolka_akcyjna',
  'prosta_spolka_akcyjna',
  'inna',
]

/** Formy ewidencji, które mają sens dla danej formy prawnej i opodatkowania. */
export function recordsFor(legalForm: LegalForm | null | undefined, taxForm: CompanyTaxForm): AccountingRecords[] {
  if (mustKeepBooks(legalForm)) return ['pelna_ksiegowosc']
  if (taxForm === 'ryczalt') return ['ewidencja_przychodow']
  if (taxForm === 'karta_podatkowa') return ['brak']
  if (CIT_FORMS.includes(taxForm)) return ['pelna_ksiegowosc']
  if (legalForm === 'spolka_partnerska') return ['kpir', 'pelna_ksiegowosc']
  // ФОП на загальній системі: облік доходів і витрат
  return ['kpir', 'pelna_ksiegowosc']
}

export function defaultRecordsFor(
  legalForm: LegalForm | null | undefined,
  taxForm: CompanyTaxForm,
): AccountingRecords | null {
  // Spółka z o.o., S.A., PSA, spółki komandytowe i inne osoby prawne: zawsze księgi rachunkowe – także bez formy opodatkowania
  if (mustKeepBooks(legalForm)) return 'pelna_ksiegowosc'
  if (taxForm === 'not_set') return null
  return recordsFor(legalForm, taxForm)[0]
}

/** Forma prawna z obowiązkiem ksiąg rachunkowych niezależnie od przychodów (art. 2 ust. 1 ustawy o rachunkowości). */
export function mustKeepBooks(legalForm: LegalForm | null | undefined): boolean {
  return !!legalForm && CAPITAL_OR_CIT.includes(legalForm)
}

/** Formy ewidencji dozwolone dla osoby prawnej (null – ФОП, bez obowiązku ksiąg). */
export function booksRecordsFor(legalForm: LegalForm | null | undefined): AccountingRecords[] | null {
  return mustKeepBooks(legalForm) ? ['pelna_ksiegowosc'] : null
}

/** Podpowiedź pod polem „Форма обліку”: jak program ustala formę dla danej formy prawnej. */
export function recordsRuleText(legalForm: LegalForm | null | undefined, taxForm: CompanyTaxForm): string | null {
  if (mustKeepBooks(legalForm))
    return `${LEGAL_FORM_LABELS[legalForm!]}: юридична особа завжди веде повний бухгалтерський облік, програма встановлює це сама.`
  if (taxForm === 'ryczalt') return 'Єдиний податок: облік доходів.'
  if (!legalForm || taxForm === 'not_set' || taxForm === 'karta_podatkowa') return null
  return 'Загальна система: книга обліку доходів і витрат.'
}

/** Stawki ryczałtu od przychodów ewidencjonowanych (art. 12 ustawy o ryczałcie). */
export const RYCZALT_RATES = [5, 3] as const
/** Formy pokazywane do wyboru w UA; pozostałe zostają w typach dla kodu wspólnego z PL. */
export const UA_LEGAL_FORMS: LegalForm[] = [
  'jdg',
  'spolka_zoo',
  'spolka_akcyjna',
  'spolka_jawna',
  'spolka_komandytowa',
  'inna',
]

export const UA_TAX_FORMS: CompanyTaxForm[] = ['ryczalt', 'skala', 'cit_19']

export function isLegalForm(v: unknown): v is LegalForm {
  return typeof v === 'string' && v in LEGAL_FORM_LABELS
}
export function isCompanyTaxForm(v: unknown): v is CompanyTaxForm {
  return typeof v === 'string' && v in COMPANY_TAX_FORM_LABELS
}
export function isAccountingRecords(v: unknown): v is AccountingRecords {
  return typeof v === 'string' && v in ACCOUNTING_RECORDS_LABELS
}
export function isRyczaltRate(v: unknown): v is number {
  return typeof v === 'number' && (RYCZALT_RATES as readonly number[]).includes(v)
}

/** Odczyt wartości z bazy, także sprzed migracji ('vat', 'kpir'). */
export function normalizeTaxForm(v: unknown): CompanyTaxForm {
  if (isCompanyTaxForm(v)) return v
  return 'not_set'
}

/** Rozpoznanie formy prawnej po nazwie (np. po pobraniu danych z rejestru). Zwraca null, gdy nie wiadomo. */
export function guessLegalForm(name: string | null | undefined): LegalForm | null {
  const n = (name || '').toLowerCase()
  if (!n) return null
  if (/sp\.?\s*z\s*o\.?\s*o|spółka z ograniczoną/.test(n)) return 'spolka_zoo'
  if (/prosta spółka akcyjna|\bp\.?s\.?a\.?$/.test(n)) return 'prosta_spolka_akcyjna'
  if (/komandytowo-akcyjna|\bs\.?k\.?a\.?$/.test(n)) return 'spolka_komandytowo_akcyjna'
  if (/spółka komandytowa|sp\.\s*k\.?$|\bsp\.?k\.?$/.test(n)) return 'spolka_komandytowa'
  if (/spółka akcyjna|\bs\.a\.?$|\bsa$/.test(n)) return 'spolka_akcyjna'
  if (/spółka jawna|sp\.\s*j\.?$|\bsp\.?j\.?$/.test(n)) return 'spolka_jawna'
  if (/spółka partnerska|sp\.\s*p\.?$|\bsp\.?p\.?$/.test(n)) return 'spolka_partnerska'
  if (/spółka cywilna|\bs\.\s*c\.?$|\bs\.c\.?$/.test(n)) return 'spolka_cywilna'
  return null
}

/** Mapowanie formy prawnej z GUS (pole FormaPrawna / opis) na naszą wartość. */
export function legalFormFromGus(text: string | null | undefined): LegalForm | null {
  const t = (text || '').toLowerCase()
  if (!t) return null
  if (t.includes('osoba fizyczna') || t.includes('osoby fizyczne prowadzące')) return 'jdg'
  return guessLegalForm(t)
}

/**
 * Walidacja pól podatkowych z żądania API. Pola undefined są pomijane (nie zmieniamy ich),
 * null czyści wartość. Zwraca pola gotowe do zapisu w companies albo komunikat błędu.
 */
export function parseTaxFields(input: {
  legalForm?: unknown
  taxForm?: unknown
  ryczaltRate?: unknown
  accountingRecords?: unknown
  pkdMain?: unknown
  ipBox?: unknown
}): { fields: Record<string, unknown>; error?: string } {
  const fields: Record<string, unknown> = {}

  if (input.pkdMain !== undefined) {
    const pkd = normalizePkd(input.pkdMain)
    if (input.pkdMain !== null && input.pkdMain !== '' && !pkd) {
      return { fields, error: 'Неправильний код КВЕД (наприклад, 43.33)' }
    }
    fields.pkd_main = pkd
  }
  if (input.ipBox !== undefined) fields.ip_box = input.ipBox === true

  if (input.legalForm !== undefined) {
    if (input.legalForm !== null && input.legalForm !== '' && !isLegalForm(input.legalForm)) {
      return { fields, error: 'Nieznana forma prawna' }
    }
    fields.legal_form = input.legalForm || null
  }

  if (input.taxForm !== undefined) {
    // Stare wartości z poprzedniej wersji formularza.
    const raw = input.taxForm === 'vat' || input.taxForm === 'kpir' || input.taxForm == null ? 'not_set' : input.taxForm
    if (!isCompanyTaxForm(raw)) return { fields, error: 'Nieznana forma opodatkowania' }
    const legal = fields.legal_form as LegalForm | null | undefined
    if (raw !== 'not_set' && legal && !taxFormsFor(legal).includes(raw)) {
      return {
        fields,
        error: `Forma „${COMPANY_TAX_FORM_LABELS[raw]}” nie jest dostępna dla: ${LEGAL_FORM_LABELS[legal]}`,
      }
    }
    fields.tax_form = raw
    if (raw !== 'ryczalt') fields.ryczalt_rate = null
    if (input.taxForm === 'kpir' && input.accountingRecords === undefined) fields.accounting_records = 'kpir'
  }

  if (input.ryczaltRate !== undefined && fields.ryczalt_rate === undefined) {
    const rate = input.ryczaltRate === null || input.ryczaltRate === '' ? null : Number(input.ryczaltRate)
    if (rate !== null && !isRyczaltRate(rate)) return { fields, error: 'Ставка єдиного податку може бути 5% або 3%' }
    fields.ryczalt_rate = rate
  }

  if (input.accountingRecords !== undefined) {
    if (
      input.accountingRecords !== null &&
      input.accountingRecords !== '' &&
      !isAccountingRecords(input.accountingRecords)
    ) {
      return { fields, error: 'Nieznana forma ewidencji' }
    }
    fields.accounting_records = input.accountingRecords || null
  }

  // Spółka z o.o. i inne osoby prawne: zawsze księgi rachunkowe (nie da się zapisać KPiR ani pustej ewidencji)
  const allowed = booksRecordsFor(fields.legal_form as LegalForm | null | undefined)
  // (NGO bez podanej formy ewidencji: zostaje zapisana – może to być uproszczona ewidencja)
  const keepNgo = fields.accounting_records === undefined && fields.legal_form === 'inna'
  if (allowed && !keepNgo && !allowed.includes(fields.accounting_records as AccountingRecords))
    fields.accounting_records = 'pelna_ksiegowosc'

  return { fields }
}

// PKD i podpowiedź stawki ryczałtu

/** Kod PKD w formacie 43.33.Z (przyjmuje też 4333Z, 43.33 Z itp.). null, gdy nie da się odczytać. */
export function normalizePkd(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const m = v
    .toUpperCase()
    .replace(/[\s.]/g, '')
    .match(/^(\d{2})(\d{2})[A-Z]?$/)
  return m ? `${m[1]}.${m[2]}` : null
}

/**
 * Przychody od podmiotu powiązanego od 1.01.2027 (Dz.U. 2026 poz. 1585; reguły w lib/legal/rules.ts):
 * art. 12 ust. 1 pkt 4 – nadwyżka ponad 100 000 zł od podmiotu powiązanego 15% zamiast 12,5%,
 * art. 12 ust. 1 pkt 1 lit. b – najem/dzierżawa własności intelektualnej (np. znaku towarowego) z podmiotem
 * powiązanym 17% (bez praw autorskich). Najem nieruchomości nie podlega 17%.
 */
export const RYCZALT_RELATED_PARTY_FROM_YEAR = 2027

/** Dopisek o podmiocie powiązanym do podpowiedzi stawki dla najmu (pusty przed 2027 r.). */
export function ryczaltRelatedPartyNote(year: number): string {
  if (year < RYCZALT_RELATED_PARTY_FROM_YEAR) return ''
  return '; od 2027 r. nadwyżka ponad 100 000 zł od podmiotu powiązanego – 15%, a najem znaku towarowego i innej własności intelektualnej podmiotowi powiązanemu – 17%'
}

/**
 * Orientacyjna stawka ryczałtu dla głównego PKD (art. 12 ustawy o ryczałcie).
 * Stawkę wyznacza faktyczny rodzaj usługi (PKWiU), więc to tylko podpowiedź dla księgowej.
 * `over100k` – stawka od nadwyżki ponad 100 000 zł rocznie (pkt 4: zakwaterowanie, najem, pojazdy).
 * `year` – rok, którego dotyczy podpowiedź (domyślnie bieżący); od 2027 r. dochodzi dopisek o podmiocie powiązanym.
 */
export function ryczaltRateHint(
  pkd: string | null | undefined,
  year: number = new Date().getFullYear(),
): { rate: number; reason: string; over100k?: number } | null {
  const p = normalizePkd(pkd ?? '')
  if (!p) return null
  const is = (...prefixes: string[]) => prefixes.some(x => p.startsWith(x))
  const over100 = `nadwyżka ponad 100 000 zł 12,5%${ryczaltRelatedPartyNote(year)}`
  const freelance = 'wolny zawód wykonywany osobiście, bez zatrudniania w tym zawodzie: 17%'
  // Kody PKD 2007 i PKD 2025 (od 2027 r. w rejestrach są tylko nowe): ten sam numer działu bywa inną działalnością
  // Pośrednictwo ma w PKD 2025 osobne kody; w PKWiU to dział 79 albo 82.9 (pkt 2 lit. t i v), a nie usługa, której dotyczy
  if (is('43.6', '53.3', '55.4', '56.4', '77.5', '82.4', '85.61', '86.97', '87.91', '95.4', '96.4'))
    return { rate: 15, reason: 'pośrednictwo w usługach (15%)' }
  // Pośrednictwo w sprzedaży detalicznej wyspecjalizowanej: stawka zależy od towaru i umowy, więc nie podpowiadamy
  if (is('47.92')) return null
  // Ten sam kod w PKD 2007 to sprzedaż przez internet, a w PKD 2025 pośrednictwo
  if (is('47.91'))
    return { rate: 3, reason: 'sprzedaż towarów, także przez internet (3%; prowizja za pośrednictwo: inna stawka)' }
  if (is('41', '42', '43'))
    return { rate: 5.5, reason: 'roboty budowlane (dział 41–43 PKD), w tym prace wykończeniowe' }
  // pkt 7 lit. b: 3% to handel; naprawa pojazdów (45.2, w PKD 2025 95.3) jest usługą z pkt 5 lit. a
  if (is('45.2', '95.3')) return { rate: 8.5, reason: 'naprawa pojazdów (8,5%, sprzedaż części i towarów 3%)' }
  if (is('46.1')) return { rate: 15, reason: 'pośrednictwo w sprzedaży hurtowej (15%)' }
  if (is('45', '46', '47')) return { rate: 3, reason: 'handel (3%)' }
  if (is('33')) return { rate: 8.5, reason: 'naprawa i instalowanie maszyn (8,5%)' }
  if (p >= '10' && p < '33')
    return { rate: 5.5, reason: 'działalność wytwórcza (5,5%, z materiału powierzonego przez klienta 8,5%)' }
  if (is('49.41'))
    return { rate: 5.5, reason: 'przewóz ładunków autami o ładowności powyżej 2 ton (5,5%, mniejszymi autami 8,5%)' }
  if (is('49', '50', '51')) return { rate: 8.5, reason: 'przewóz osób i pozostały transport (8,5%)' }
  if (is('52'))
    return { rate: 8.5, reason: 'magazynowanie i usługi dla transportu (8,5%, część usług, np. parkingi, 15%)' }
  if (is('53')) return { rate: 8.5, reason: 'usługi kurierskie i pocztowe (8,5%)' }
  if (is('55')) return { rate: 8.5, reason: `zakwaterowanie (8,5%, ${over100})`, over100k: 12.5 }
  if (is('56')) return { rate: 3, reason: 'gastronomia (3%, sprzedaż alkoholu powyżej 1,5% – 8,5%)' }
  if (is('62.01', '62.10')) return { rate: 12, reason: 'działalność związana z oprogramowaniem (12%)' }
  if (is('58.2', '62')) return { rate: 12, reason: 'oprogramowanie i usługi IT (12%, część usług 8,5%)' }
  if (is('60', '63'))
    return { rate: 15, reason: 'przetwarzanie danych, media i usługi informacyjne (15%, część usług 8,5%)' }
  if (is('64', '65', '66')) return { rate: 15, reason: `finanse i ubezpieczenia (15%, ${freelance})` }
  if (is('68.10', '68.11')) return { rate: 10, reason: 'kupno i sprzedaż nieruchomości na własny rachunek (10%)' }
  // Deweloper (68.12 w PKD 2025): stawka zależy od umowy i tego, kto buduje, więc nie podpowiadamy
  if (is('68.12')) return null
  if (is('68.3')) return { rate: 15, reason: 'pośrednictwo, wycena i zarządzanie nieruchomościami na zlecenie (15%)' }
  if (is('68')) return { rate: 8.5, reason: `najem i obsługa nieruchomości (8,5%, ${over100})`, over100k: 12.5 }
  if (is('71')) return { rate: 14, reason: 'architektura, inżynieria i badania techniczne (14%)' }
  if (is('72')) return { rate: 8.5, reason: `badania naukowe i prace rozwojowe (8,5%, ${over100})`, over100k: 12.5 }
  if (is('74.1')) return { rate: 14, reason: 'specjalistyczne projektowanie (14%)' }
  if (is('69', '74.3')) return { rate: 15, reason: `usługi profesjonalne (15%, ${freelance})` }
  if (is('70', '73', '74.2')) return { rate: 15, reason: 'usługi profesjonalne (15%, część usług 8,5%)' }
  if (is('77.39'))
    return { rate: 8.5, reason: `wynajem sprzętu (8,5%; motocykle, przyczepy kempingowe i kontenery: ${over100})` }
  if (is('77.1', '77.34', '77.35', '77.4'))
    return { rate: 8.5, reason: `wynajem pojazdów i własności intelektualnej (8,5%, ${over100})`, over100k: 12.5 }
  if (is('78', '79', '80')) return { rate: 15, reason: 'zatrudnienie, turystyka i ochrona (15%)' }
  if (is('81.1', '82.2', '82.3', '82.9'))
    return { rate: 15, reason: 'obsługa budynków i wspomaganie firm (15%, część usług 8,5%)' }
  if (is('86')) return { rate: 14, reason: 'opieka zdrowotna (14%)' }
  if (is('87')) return { rate: 8.5, reason: `pomoc społeczna z zakwaterowaniem (8,5%, ${over100})`, over100k: 12.5 }
  if (is('88.91')) return { rate: 8.5, reason: 'opieka dzienna nad dziećmi (8,5%)' }
  if (is('88')) return { rate: 15, reason: 'pomoc społeczna bez zakwaterowania (15%, część usług 8,5%)' }
  if (is('90', '93')) return { rate: 15, reason: 'kultura, sport, rozrywka i rekreacja (15%)' }
  // art. 12 ust. 1 pkt 5 lit. a: usługi 8,5% bez progu (próg 100 000 zł dotyczy tylko przychodów z pkt 4)
  return { rate: 8.5, reason: 'pozostałe usługi (8,5%)' }
}

// Zakres księgowości wg formy prawnej i opodatkowania (kafelki i moduły księgowej)

export interface AccountingScope {
  /** Czy wiadomo cokolwiek o formie firmy; gdy nie, pokazujemy wszystkie moduły. */
  known: boolean
  /** KPiR albo ewidencja przychodów (ryczałt) */
  kpir: boolean
  /** ryczałt: ewidencja przychodów zamiast KPiR */
  ryczalt: boolean
  /** Pełna księgowość: plan kont, dziennik, obroty, bilans */
  pelna: boolean
  /** Podatnik CIT: CIT-8, estoński CIT, zamknięcie roku z CIT */
  cit: boolean
  /** Roczne zeznania PIT właściciela albo wspólników */
  pit: boolean
  /** Organizacja pozarządowa na uproszczonej ewidencji przychodów i kosztów (zamiast ksiąg) */
  uepik?: boolean
  /** Czynny podatnik VAT: rejestry VAT i JPK_V7 (zwolniony z VAT ich nie potrzebuje) */
  vat: boolean
}

/** Dział księgowości zależny od formy firmy (strony i pozycje menu). */
export type ScopeKey = keyof Omit<AccountingScope, 'known' | 'ryczalt' | 'uepik'>

/** Działy zależne od formy firmy: nazwa i powód, gdy nie dotyczą (karta w Ustawieniach programu, blokada strony). */
export const SCOPE_SECTIONS: { key: ScopeKey; label: string; reason: string }[] = [
  {
    key: 'kpir',
    label: 'Книга обліку доходів (і витрат)',
    reason: 'Книга обліку доходів і витрат – для ФОП і фірм без повного бухобліку.',
  },
  {
    key: 'pelna',
    label: 'Повний бухоблік: план рахунків, журнал, звітність',
    reason:
      'План рахунків, журнал, баланс і фінансова звітність – для фірм із повним бухобліком (ТОВ, АТ і платники податку на прибуток).',
  },
  {
    key: 'cit',
    label: 'Податок на прибуток і закриття року',
    reason: 'Податок на прибуток стосується юридичних осіб (ТОВ, АТ) на загальній системі.',
  },
  {
    key: 'vat',
    label: 'ПДВ: плитки ПДВ на панелі клієнта',
    reason:
      'ПДВ – лише для платників ПДВ. Ця фірма не є платником ПДВ (змінити: «Мої клієнти» → редагування фірми → платник ПДВ).',
  },
]

export const SCOPE_KEYS: ScopeKey[] = ['kpir', 'pelna', 'cit', 'pit', 'vat']

/** Działy włączone ręcznie (companies.scope_sections_on): tylko znane klucze, bez powtórzeń. */
export function cleanScopeOn(v: unknown): ScopeKey[] {
  if (!Array.isArray(v)) return []
  return SCOPE_KEYS.filter(k => v.includes(k))
}

/**
 * Zakres księgowości firmy. `manualOn` – działy, które administrator włączył ręcznie w Ustawieniach programu
 * („Pokaż w menu”), mimo że wg formy firmy nie są potrzebne (np. po zmianie formy, zanim zmieni się ją w danych firmy).
 */
export function accountingScope(
  c:
    | {
        legal_form?: string | null
        tax_form?: string | null
        accounting_records?: string | null
        vat_payer?: boolean | null
      }
    | null
    | undefined,
  manualOn?: readonly string[] | null,
): AccountingScope {
  const auto = autoAccountingScope(c)
  const on = cleanScopeOn(manualOn)
  if (on.length === 0) return auto
  const scope = { ...auto }
  for (const k of on) scope[k] = true
  return scope
}

/** Zakres wyłącznie wg formy prawnej, opodatkowania, ewidencji i VAT (bez ręcznych włączeń). */
export function autoAccountingScope(
  c:
    | {
        legal_form?: string | null
        tax_form?: string | null
        accounting_records?: string | null
        vat_payer?: boolean | null
      }
    | null
    | undefined,
): AccountingScope {
  // Brak informacji = czynny VAT (tak zapisujemy nowe firmy)
  const vat = c?.vat_payer !== false
  const legal = isLegalForm(c?.legal_form) ? (c!.legal_form as LegalForm) : null
  const tax = normalizeTaxForm(c?.tax_form)
  const records = isAccountingRecords(c?.accounting_records) ? (c!.accounting_records as AccountingRecords) : null
  if (!legal && tax === 'not_set' && !records) {
    return { known: false, kpir: true, ryczalt: true, pelna: true, cit: true, pit: true, vat }
  }
  // NGO na uproszczonej ewidencji: bez ksiąg i KPiR, zeznanie CIT-8 z CIT-8/O
  if (records === 'uepik')
    return { known: true, kpir: false, ryczalt: false, pelna: false, cit: true, pit: false, vat, uepik: true }
  const capital = !!legal && CAPITAL_OR_CIT.includes(legal)
  const cit = CIT_FORMS.includes(tax) || capital
  const pelna = cit || records === 'pelna_ksiegowosc'
  const ryczalt = !pelna && (tax === 'ryczalt' || records === 'ewidencja_przychodow')
  return { known: true, kpir: !pelna, ryczalt, pelna, cit, pit: !cit, vat }
}

/** Zakres księgowości potrzebny do strony (null = strona dla każdej firmy). */
export function scopeForPath(pathname: string): ScopeKey | null {
  if (/^\/ksiegi\/?$/.test(pathname)) return 'kpir'
  if (/^\/pit-roczne(\/|$)/.test(pathname)) return 'pit'
  // Checklisty JDG: firmy na PIT (nie spółki CIT)
  if (/^\/checklists(\/|$)/.test(pathname)) return 'pit'
  // Rejestry VAT i JPK_V7 (bez „VAT-UE, VAT-27, złe długi” – VAT-UE składa też firma zwolniona z VAT)
  if (/^\/invoices\/vat\/?$/.test(pathname)) return 'vat'
  if (/^\/ksiegowosc\/sprawozdania(\/|$)/.test(pathname)) return 'pelna'
  if (/^\/ksiegowosc\/?$/.test(pathname)) return 'pelna'
  return null
}

/** Krótki opis formy firmy, np. „JDG · ryczałt 5,5%” albo „Spółka z o.o. · CIT 9%”. */
export function companyFormSummary(c: {
  legal_form?: string | null
  tax_form?: string | null
  ryczalt_rate?: number | string | null
}): string {
  const parts: string[] = []
  if (isLegalForm(c.legal_form)) parts.push(c.legal_form === 'jdg' ? 'JDG' : LEGAL_FORM_LABELS[c.legal_form])
  const tax = normalizeTaxForm(c.tax_form)
  if (tax !== 'not_set') {
    parts.push(
      tax === 'ryczalt' && c.ryczalt_rate != null
        ? `ryczałt ${String(Number(c.ryczalt_rate)).replace('.', ',')}%`
        : COMPANY_TAX_FORM_SHORT[tax],
    )
  }
  return parts.join(' · ') || 'Forma nieustawiona'
}

// Dane z rejestru („Pobierz dane”)

export interface RegistryLookup {
  source?: string | null
  /** opis formy prawnej z rejestru (np. „osoba fizyczna”) */
  legalForm?: string | null
  /** forma prawna wyliczona po stronie serwera (company-by-nip) */
  legalFormKey?: string | null
  name?: string | null
  krs?: string | null
  pkd?: string | null
}

/**
 * Forma prawna z danych rejestru: CEIDG i osoba fizyczna z GUS = JDG, potem nazwa firmy,
 * a gdy jest numer KRS i nic więcej nie wiadomo – spółka z o.o. (najczęstsza spółka w KRS).
 */
export function registryLegalForm(d: RegistryLookup): LegalForm | null {
  if (isLegalForm(d.legalFormKey)) return d.legalFormKey
  if (d.source === 'CEIDG') return 'jdg'
  const fromText = legalFormFromGus(d.legalForm) ?? guessLegalForm(d.name)
  if (fromText) return fromText
  if ((d.krs ?? '').replace(/\D/g, '')) return 'spolka_zoo'
  return null
}

/**
 * Pola formy prawnej, opodatkowania i PKD po „Pobierz dane”. Forma prawna i PKD zawsze pochodzą z rejestru
 * (stare wartości poprzedniej firmy nie zostają). Forma opodatkowania i ewidencja zostają tylko dla tego samego
 * podmiotu (np. odświeżenie danych w edycji firmy) przy niezmienionej formie prawnej; w innym wypadku są czyszczone.
 */
export function taxFieldsFromRegistry(
  prev: { legal_form: LegalForm | null; tax_form: CompanyTaxForm; pkd_main?: string | null },
  d: RegistryLookup,
  opts: { sameEntity: boolean },
): {
  legal_form: LegalForm | null
  pkd_main: string | null
  tax_form?: CompanyTaxForm
  ryczalt_rate?: number | null
  accounting_records?: AccountingRecords | null
  ip_box?: boolean
} {
  const fromRegistry = registryLegalForm(d)
  const legal = fromRegistry ?? (opts.sameEntity ? prev.legal_form : null)
  const pkd = normalizePkd(d.pkd ?? '') ?? (opts.sameEntity ? (prev.pkd_main ?? null) : null)
  const keepTax =
    opts.sameEntity &&
    legal === prev.legal_form &&
    (prev.tax_form === 'not_set' || taxFormsFor(legal).includes(prev.tax_form))
  if (keepTax) return { legal_form: legal, pkd_main: pkd }
  return {
    legal_form: legal,
    pkd_main: pkd,
    tax_form: 'not_set',
    ryczalt_rate: null,
    accounting_records: null,
    ip_box: false,
  }
}

/** JDG i spółka cywilna nie są w KRS – pole KRS w formularzach jest dla nich ukryte. */
export function noKrs(legalForm: LegalForm | null | undefined): boolean {
  return legalForm === 'jdg' || legalForm === 'spolka_cywilna'
}
