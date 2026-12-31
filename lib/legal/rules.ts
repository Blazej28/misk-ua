/**
 * Rejestr reguł podatkowych i składkowych z podstawą prawną, datą obowiązywania, wersją i statusem weryfikacji.
 *
 * Status:
 * - VERIFIED – sprawdzone w tekście aktu opublikowanego w Dzienniku Ustaw / Monitorze Polskim,
 * - PENDING_LEGAL_CONFIRMATION – akt lub komunikat jeszcze nieopublikowany; wartość tymczasowa,
 *   dokumentów zależnych od niej nie da się sfinalizować ani wysłać,
 * - OFFICIAL_GUIDANCE – stanowisko Ministerstwa Finansów (objaśnienia, odpowiedź MF); nie jest przepisem ani
 *   interpretacją ogólną, ale wskazuje sposób stosowania,
 * - INTERPRETATION_PENDING – robocza interpretacja programu tam, gdzie przepis i MF milczą; wymaga decyzji księgowej
 *   albo potwierdzenia (interpretacja, objaśnienia), a program pozwala przeliczyć wynik po rozstrzygnięciu,
 * - NOT_VERIFIED – brak dostępu do źródła albo źródło niesprawdzone; reguła nie może być traktowana jako potwierdzona.
 *
 * Zmiana statusu na VERIFIED tylko po sprawdzeniu opublikowanego aktu (link w `url`).
 */

export type VerificationStatus =
  'VERIFIED' | 'OFFICIAL_GUIDANCE' | 'PENDING_LEGAL_CONFIRMATION' | 'INTERPRETATION_PENDING' | 'NOT_VERIFIED'

export interface LegalRule {
  id: string
  title: string
  /** wartość reguły czytelnie (np. „8,5% do 100 000 zł, 15% nadwyżki”) */
  value: string
  /** podstawa prawna: akt, artykuł, ustęp */
  source: string
  url: string | null
  /** od kiedy reguła obowiązuje (RRRR-MM-DD) */
  effectiveFrom: string
  effectiveTo?: string
  /** wersja reguły w programie – rośnie przy każdej zmianie treści albo statusu */
  version: number
  status: VerificationStatus
  /** data ostatniego sprawdzenia źródła */
  checkedAt: string
  note?: string
}

const RYCZALT_ACT = 'ustawa o zryczałtowanym podatku dochodowym (Dz.U. 2025 poz. 843 ze zm.)'
const AMEND_1585 = 'Dz.U. 2026 poz. 1585, art. 3 pkt 3 i art. 4 ust. 1'
const ELI_1585 = 'https://eli.gov.pl/eli/DU/2026/1585'
const ELI_843 = 'https://eli.gov.pl/eli/DU/2025/843'
const DRUK_3137 = 'https://www.sejm.gov.pl/Sejm10.nsf/druk.xsp?nr=3137'
const PIT_ACT = 'ustawa o podatku dochodowym od osób fizycznych (Dz.U. 2026 poz. 592)'
const ELI_592 = 'https://eli.gov.pl/eli/DU/2026/592'
const MF_NAJEM =
  'https://www.rp.pl/podatki/art45616781-podwyzka-podatku-z-najmu-ministerstwo-finansow-wyjasnia-jak-go-liczyc'

export const LEGAL_RULES: readonly LegalRule[] = [
  {
    id: 'RYCZ-PKT4-PROG',
    title: 'Ryczałt – próg 100 000 грн dla przychodów z art. 12 ust. 1 pkt 4',
    value: '8,5% przychodów do 100 000 грн, 12,5% od nadwyżki',
    source: `${RYCZALT_ACT}, art. 12 ust. 1 pkt 4`,
    url: ELI_843,
    effectiveFrom: '2023-01-01',
    version: 1,
    status: 'VERIFIED',
    checkedAt: '2026-12-16',
    note: 'Jeden próg na sumę wszystkich przychodów z pkt 4 lit. a–g w roku, nie osobno na kontrahenta, lokal czy umowę.',
  },
  {
    id: 'RYCZ-PKT4-POWIAZANY-15',
    title: 'Ryczałt – nadwyżka ponad 100 000 грн od podmiotu powiązanego',
    value: '8,5% do 100 000 грн, 15% od nadwyżki uzyskanej od podmiotu powiązanego (od niepowiązanego 12,5%)',
    source: `${RYCZALT_ACT}, art. 12 ust. 1 pkt 4 w brzmieniu z ${AMEND_1585}`,
    url: ELI_1585,
    effectiveFrom: '2027-01-01',
    version: 1,
    status: 'VERIFIED',
    checkedAt: '2026-12-16',
    note: 'Dotyczy wszystkich przychodów z pkt 4 (najem prywatny i w działalności, zakwaterowanie, B+R, wynajem pojazdów, IP z PKWiU 77.40 od niepowiązanego itd.).',
  },
  {
    id: 'RYCZ-IP-POWIAZANY-17',
    title: 'Ryczałt – najem i dzierżawa własności intelektualnej z podmiotem powiązanym',
    value:
      '17% całego przychodu, w najmie prywatnym i w działalności; bez prac chronionych prawem autorskim (relacja do progu 100 000 грн – osobna reguła RYCZ-IP17-POZA-PROGIEM)',
    source: `${RYCZALT_ACT}, art. 12 ust. 1 pkt 1 lit. b w brzmieniu z ${AMEND_1585}`,
    url: ELI_1585,
    effectiveFrom: '2027-01-01',
    version: 2,
    status: 'VERIFIED',
    checkedAt: '2026-12-16',
    note: `Zakres potwierdza uzasadnienie projektu (druk sejmowy nr 3137): stawka 17% dotyczy umów najmu, dzierżawy i podobnych, których przedmiotem jest własność intelektualna i podobne produkty (np. znak towarowy), także w najmie prywatnym. Najem nieruchomości od podmiotu powiązanego – 15% nadwyżki (RYCZ-PKT4-POWIAZANY-15). ${DRUK_3137}`,
  },
  {
    id: 'RYCZ-PODMIOT-POWIAZANY',
    title: 'Ryczałt – definicja podmiotu powiązanego',
    value: 'podmiot powiązany w rozumieniu art. 23m ust. 1 pkt 4 ustawy o PIT',
    source: `${RYCZALT_ACT}, art. 4 ust. 1 pkt 19 w brzmieniu z ${AMEND_1585}`,
    url: ELI_1585,
    effectiveFrom: '2027-01-01',
    version: 1,
    status: 'VERIFIED',
    checkedAt: '2026-12-16',
  },
  {
    id: 'RYCZ-MALZONKOWIE-200K',
    title: 'Ryczałt – próg 200 000 грн dla małżonków (najem prywatny)',
    value:
      'próg z art. 12 ust. 1 pkt 4 wynosi 200 000 грн, gdy małżonkowie złożyli oświadczenie o opodatkowaniu całości przychodu przez jednego z nich',
    source: `${RYCZALT_ACT}, art. 12 ust. 6 i 13`,
    url: ELI_843,
    effectiveFrom: '2023-01-01',
    version: 1,
    status: 'VERIFIED',
    checkedAt: '2026-12-16',
    note: 'Oświadczenie z ust. 6 dotyczy przychodów z art. 6 ust. 1a (najem prywatny). Przychody z działalności – zawsze 100 000 грн.',
  },
  {
    id: 'RYCZ-ZRODLA-ODREBNIE',
    title: 'Ryczałt – próg liczony odrębnie dla działalności i najmu prywatnego',
    value: 'kwota z art. 12 ust. 1 pkt 4 dotyczy odrębnie przychodów z działalności i z art. 6 ust. 1a',
    source: `${RYCZALT_ACT}, art. 12 ust. 14`,
    url: ELI_843,
    effectiveFrom: '2023-01-01',
    version: 1,
    status: 'VERIFIED',
    checkedAt: '2026-12-16',
  },
  {
    id: 'RYCZ-BRAK-PODZIALU-15',
    title: 'Ryczałt – ewidencja bez podziału na rodzaje działalności',
    value: 'przy przychodach z pkt 4 ryczałt 15% (do 2026 r. 12,5%)',
    source: `${RYCZALT_ACT}, art. 12 ust. 3 pkt 4 w brzmieniu z ${AMEND_1585}`,
    url: ELI_1585,
    effectiveFrom: '2027-01-01',
    version: 1,
    status: 'VERIFIED',
    checkedAt: '2026-12-16',
  },
  {
    id: 'RYCZ-MIESZANE-KOLEJNOSC',
    title: 'Ryczałt – nadwyżka ponad próg przy przychodach od powiązanych i niepowiązanych',
    value:
      'próg 100 000 грн wspólny dla przychodów od powiązanych i niepowiązanych; o stawce nadwyżki (12,5% albo 15%) decyduje chronologia uzyskania przychodów (data przychodu podatkowego)',
    source: `${RYCZALT_ACT}, art. 12 ust. 1 pkt 4; stanowisko Ministerstwa Finansów dla „Rzeczpospolitej” z 10.12.2026 r.`,
    url: MF_NAJEM,
    effectiveFrom: '2027-01-01',
    version: 2,
    status: 'OFFICIAL_GUIDANCE',
    checkedAt: '2026-12-16',
    note: 'Przykład MF: przychód narastająco 90 000 грн, w czerwcu 8000 грн od powiązanego i 10 000 грн od niepowiązanego – gdy pierwszy wpłaca powiązany, podatek za miesiąc 1850 грн; gdy niepowiązany – 2050 грн. Odpowiedź MF dla prasy, nie interpretacja ogólna.',
  },
  {
    id: 'RYCZ-MIESZANE-ROCZNE',
    title: 'Ryczałt – PIT-28 z kwot rocznych przy przychodach mieszanych ponad próg',
    value:
      'bez historii wpłat program nie zakłada kolejności: użytkownik podaje, ile z nadwyżki pochodzi od podmiotu powiązanego (15%), inaczej zeznania nie da się zapisać',
    source: `${RYCZALT_ACT}, art. 12 ust. 1 pkt 4; stanowisko MF z 10.12.2026 r. (chronologia)`,
    url: MF_NAJEM,
    effectiveFrom: '2027-01-01',
    version: 2,
    status: 'OFFICIAL_GUIDANCE',
    checkedAt: '2026-12-16',
    note: 'Wersja 1 (16.12.2026) zakładała, że przychód od podmiotu powiązanego jest ostatni – usunięte decyzją właściciela.',
  },
  {
    id: 'RYCZ-JEDNOCZESNE-PROPORCJA',
    title: 'Ryczałt – przychody z tego samego dnia przekraczające próg (powiązany i niepowiązany)',
    value:
      'gdy kolejności nie da się ustalić: propozycja podziału nadwyżki proporcjonalnie do kwot; wymaga decyzji księgowej (Zatwierdź / Popraw / Odrzuć / Do konsultacji); nigdy wg id, importu ani kontrahenta',
    source: `${RYCZALT_ACT}, art. 12 ust. 1 pkt 4 (przepis i stanowisko MF nie rozstrzygają przychodów jednoczesnych)`,
    url: ELI_1585,
    effectiveFrom: '2027-01-01',
    version: 1,
    status: 'INTERPRETATION_PENDING',
    checkedAt: '2026-12-16',
  },
  {
    id: 'RYCZ-IP17-POZA-PROGIEM',
    title: 'Ryczałt – przychód opodatkowany 17% (IP od podmiotu powiązanego) a próg 100 000 грн',
    value: 'przychód z art. 12 ust. 1 pkt 1 lit. b ma osobny licznik i nie wchodzi do progu z pkt 4 (roboczo)',
    source: `${RYCZALT_ACT}, art. 12 ust. 1 pkt 1 lit. b („niezależnie od tego, czy przychody te są kwalifikowane do przychodów, o których mowa w art. 6 ust. 1a, czy … pkt 4 lit. f tiret ósme”)`,
    url: ELI_1585,
    effectiveFrom: '2027-01-01',
    version: 2,
    status: 'INTERPRETATION_PENDING',
    checkedAt: '2026-12-16',
    note: 'Wniosek z brzmienia przepisu, bez wprost wyrażonej reguły. Licznik 17% jest prowadzony osobno, żeby po rozstrzygnięciu dało się przeliczyć próg.',
  },
  {
    id: 'RYCZ-PRAWA-AUTORSKIE',
    title: 'Ryczałt – prace chronione prawem autorskim wyłączone ze stawki 17%',
    value:
      'najem / licencja utworów nie podlega 17% z art. 12 ust. 1 pkt 1 lit. b; stawki nie ustala się automatycznie (także nie 8,5%) – wybiera ją księgowa',
    source: `${RYCZALT_ACT}, art. 12 ust. 1 pkt 1 lit. b („z wyłączeniem prac chronionych prawem autorskim”)`,
    url: ELI_1585,
    effectiveFrom: '2027-01-01',
    version: 1,
    status: 'VERIFIED',
    checkedAt: '2026-12-16',
  },
  {
    id: 'RYCZ-PRZEDMIOT-INTERPRETACJA',
    title: 'Ryczałt – klasyfikacja przedmiotu umowy niewynikająca wprost z ustawy',
    value:
      'know-how i inna IP → 17% od powiązanego; oprogramowanie → prawa autorskie (bez 17%); SaaS → usługa; najem ruchomości w działalności → pkt 4 tylko dla usług tam wymienionych',
    source: `${RYCZALT_ACT}, art. 12 ust. 1 pkt 1 lit. b i pkt 4 („własności intelektualnej i podobnych produktów” – bez definicji ustawowej); ustawa o prawie autorskim, art. 74`,
    url: ELI_1585,
    effectiveFrom: '2027-01-01',
    version: 1,
    status: 'INTERPRETATION_PENDING',
    checkedAt: '2026-12-16',
    note: 'Umowy mieszane i „do weryfikacji” nie dostają stawki, dopóki księgowa ich nie sklasyfikuje.',
  },
  {
    id: 'RYCZ-DATA-PRZYCHODU-DG',
    title: 'Ryczałt – data przychodu w działalności gospodarczej',
    value:
      'dzień wykonania usługi / wydania towaru, nie później niż wystawienie faktury albo zapłata; usługi rozliczane okresowo – ostatni dzień okresu; korekta (nie z błędu) – w okresie faktury korygującej; metoda kasowa – dzień zapłaty',
    source: `${RYCZALT_ACT}, art. 6 ust. 1, 1e i 1g; ${PIT_ACT}, art. 14 ust. 1c, 1e, 1i, 1m i art. 14c`,
    url: ELI_592,
    effectiveFrom: '2027-01-01',
    version: 1,
    status: 'VERIFIED',
    checkedAt: '2026-12-16',
    note: 'Nie data wprowadzenia do systemu. Program stosuje sam: wykonanie / faktura / zapłata (ust. 1c), zapłata w poprzednim okresie przed wykonaniem jako zaliczka (ust. 3 pkt 1), korekta w dacie faktury korygującej (ust. 1m) i metodę kasową. Okresu rozliczeniowego z umowy (ust. 1e) program nie zna – ustawia go księgowa w polu „Data przychodu” zapisu, tak samo korektę z powodu błędu.',
  },
  {
    id: 'RYCZ-DATA-PRZYCHODU-NAJEM',
    title: 'Ryczałt – data przychodu z najmu prywatnego',
    value: 'dzień otrzymania lub postawienia pieniędzy do dyspozycji',
    source: `${RYCZALT_ACT}, art. 6 ust. 1a`,
    url: ELI_843,
    effectiveFrom: '2027-01-01',
    version: 1,
    status: 'VERIFIED',
    checkedAt: '2026-12-16',
  },
  {
    id: 'JPK-EWP-4',
    title: 'Struktura JPK_EWP(4)',
    value:
      'ewidencja przychodów wysyłana w JPK_EWP(4) (Schemat_JPK_EWP(4)_v1-0.xsd); do czasu publikacji nowej wersji bez zmian',
    source: 'Ministerstwo Finansów – struktury JPK (podatki.gov.pl)',
    url: null,
    effectiveFrom: '2026-01-01',
    version: 1,
    status: 'NOT_VERIFIED',
    checkedAt: '2026-12-16',
    note: 'Właściciel potwierdził 16.12.2026 r., że aktualna jest JPK_EWP(4). Strona podatki.gov.pl nie była dostępna z tego środowiska – nowe XSD trzeba śledzić.',
  },
  {
    id: 'ZDROW-RYCZ-2027',
    title: 'Składka zdrowotna na ryczałcie w 2027 r.',
    value:
      '9% od 60% / 100% / 180% przeciętnego wynagrodzenia w IV kw. 2026 r. (progi przychodu 60 000 i 300 000 грн); wynagrodzenie GUS: brak',
    source:
      'ustawa o świadczeniach opieki zdrowotnej, art. 81 ust. 2e–2f i art. 79 ust. 1 (Dz.U. 2025 poz. 1461 ze zm.); komunikat Prezesa GUS (styczeń 2027)',
    url: 'https://eli.gov.pl/eli/DU/2025/1461',
    effectiveFrom: '2027-01-01',
    version: 1,
    status: 'PENDING_LEGAL_CONFIRMATION',
    checkedAt: '2026-12-16',
    note: 'Do czasu komunikatu GUS kwoty są tylko symulacją (na wynagrodzeniu z IV kw. 2025 r.), a pliku KEDU i kwoty ZUS dla klienta nie da się utworzyć.',
  },
  {
    id: 'FP-FS-2027',
    title: 'Fundusz Pracy i Fundusz Solidarnościowy w 2027 r.',
    value: 'FP 1,00% + FS 1,45% = 2,45%; przy podstawie 6019,80 грн składka 147,49 грн',
    source:
      'ustawa budżetowa na rok 2027 – tekst uchwalony przez Sejm 4.12.2026 r. (druk senacki nr 966), nieopublikowana w Dz.U. na 16.12.2026 r.',
    url: 'https://www.senat.gov.pl/download/gfx/senat/pl/senatdruki/14971/druk/966.pdf',
    effectiveFrom: '2027-01-01',
    version: 1,
    status: 'PENDING_LEGAL_CONFIRMATION',
    checkedAt: '2026-12-16',
    note: 'Wartości tymczasowe wg tekstu uchwalonego przez Sejm (podał właściciel; druk senacki nie był dostępny z tego środowiska). Status zmienić na VERIFIED dopiero po sprawdzeniu ustawy budżetowej na 2027 r. w Dzienniku Ustaw.',
  },
  {
    id: 'FP-FS-2026',
    title: 'Fundusz Pracy i Fundusz Solidarnościowy w 2026 r.',
    value: 'FP 1,00% + FS 1,45% = 2,45%',
    source: 'ustawa budżetowa na rok 2026, art. 25–26 (Dz.U. 2026 poz. 62)',
    url: 'https://eli.gov.pl/eli/DU/2026/62',
    effectiveFrom: '2026-01-01',
    effectiveTo: '2026-12-31',
    version: 1,
    status: 'VERIFIED',
    checkedAt: '2026-12-16',
  },
]

export function legalRule(id: string): LegalRule | undefined {
  return LEGAL_RULES.find(r => r.id === id)
}

/** Status reguły (brak reguły w rejestrze = NOT_VERIFIED). */
export function ruleStatus(id: string): VerificationStatus {
  return legalRule(id)?.status ?? 'NOT_VERIFIED'
}

/** Krótka etykieta statusu do wyświetlenia. */
export const STATUS_LABEL: Record<VerificationStatus, string> = {
  VERIFIED: 'sprawdzone w Dz.U.',
  PENDING_LEGAL_CONFIRMATION: 'czeka na publikację – wartość tymczasowa',
  OFFICIAL_GUIDANCE: 'stanowisko MF (niewiążące)',
  INTERPRETATION_PENDING: 'robocza interpretacja – do decyzji księgowej',
  NOT_VERIFIED: 'niesprawdzone – do potwierdzenia',
}

/**
 * Poziom pewności propozycji wynika ze statusu użytych reguł i kompletności danych, nie z deklaracji modelu AI:
 * wszystkie VERIFIED i pełne dane → wysoki; stanowisko MF albo robocza interpretacja → średni;
 * brak danych, wartości tymczasowe albo niesprawdzone źródło → niski.
 */
export function confidenceFor(ruleIds: string[], dataComplete = true): 'wysoki' | 'średni' | 'niski' {
  const st = ruleIds.map(ruleStatus)
  if (!dataComplete || st.some(s => s === 'NOT_VERIFIED' || s === 'PENDING_LEGAL_CONFIRMATION')) return 'niski'
  if (st.some(s => s === 'OFFICIAL_GUIDANCE' || s === 'INTERPRETATION_PENDING')) return 'średni'
  return 'wysoki'
}

/** Stawki Funduszu Pracy i Funduszu Solidarnościowego na rok (procent) ze statusem. */
export function fpFsRates(year: number): { fp: number; fs: number; total: number; status: VerificationStatus } {
  if (year >= 2027) return { fp: 1.0, fs: 1.45, total: 2.45, status: ruleStatus('FP-FS-2027') }
  return { fp: 1.0, fs: 1.45, total: 2.45, status: 'VERIFIED' }
}
