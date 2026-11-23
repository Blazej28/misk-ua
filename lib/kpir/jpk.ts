import type { KpirBook, KpirRow } from './book'

/**
 * Pliki JPK_PKPIR(3) i JPK_EWP(4): księgi przekazywane razem z zeznaniem rocznym (od 2026 r.)
 * albo na żądanie urzędu.
 *
 * JPK_PKPIR(3): układ wierszy (PKPIRWiersz K_1…K_17), PKPIRInfo (P_1…P_4), PKPIRSpis i PKPIRCtrl
 * wg dokumentacji schematu Schemat_JPK_PKPIR(3)_v1-0.xsd (przestrzeń nazw 2024/10/30/10302).
 * JPK_EWP(4): wiersz K_1…K_10 wg broszury MF. Nagłówek i część elementów odtwarzamy wg wzoru JPK_V7,
 * dlatego plik oznaczamy jako roboczy: przed wysyłką sprawdź go w aplikacji Klient JPK / e-mikrofirma.
 */

export const PKPIR_NS = 'http://jpk.mf.gov.pl/wzor/2024/10/30/10302/'
export const EWP_NS = 'http://jpk.mf.gov.pl/wzor/2024/10/30/10301/'
export const ETD_NS = 'http://crd.gov.pl/xml/schematy/dziedzinowe/mf/2022/09/13/eD/DefinicjeTypy/'

const esc = (v: unknown) =>
  String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const el = (name: string, v: unknown) => (v === null || v === undefined || v === '' ? '' : `<${name}>${esc(v)}</${name}>`)
const amt = (v: number) => (Math.round(v * 100) / 100).toFixed(2)
const amtOpt = (name: string, v: number) => (v ? `<${name}>${amt(v)}</${name}>` : '')
const cut = (s: string, n = 256) => (s.length > n ? s.slice(0, n) : s)

export interface JpkSubjectInput {
  nip: string
  /** osoba fizyczna (JDG) */
  firstName?: string | null
  lastName?: string | null
  birthDate?: string | null
  /** podmiot niebędący osobą fizyczną (np. spółka cywilna) */
  fullName?: string | null
  taxOffice?: string | null
  kasowyPit?: boolean
}

function subjectXml(s: JpkSubjectInput, extra = ''): string {
  const nip = (s.nip || '').replace(/\D/g, '')
  if (s.firstName && s.lastName && s.birthDate) {
    return `<Podmiot1 rola="Podatnik"><OsobaFizyczna><etd:NIP>${esc(nip)}</etd:NIP><etd:ImiePierwsze>${esc(s.firstName)}</etd:ImiePierwsze><etd:Nazwisko>${esc(s.lastName)}</etd:Nazwisko><etd:DataUrodzenia>${esc(s.birthDate)}</etd:DataUrodzenia></OsobaFizyczna>${extra}</Podmiot1>`
  }
  return `<Podmiot1 rola="Podatnik"><OsobaNiefizyczna><etd:NIP>${esc(nip)}</etd:NIP><etd:PelnaNazwa>${esc(cut(s.fullName || '', 240))}</etd:PelnaNazwa></OsobaNiefizyczna>${extra}</Podmiot1>`
}

function header(kod: string, kodSystemowy: string, wariant: number, year: number, s: JpkSubjectInput, purpose: 1 | 2) {
  return (
    '<Naglowek>' +
    `<KodFormularza kodSystemowy="${kodSystemowy}" wersjaSchemy="1-0">${kod}</KodFormularza>` +
    `<WariantFormularza>${wariant}</WariantFormularza>` +
    `<CelZlozenia>${purpose}</CelZlozenia>` +
    el('DataWytworzeniaJPK', new Date().toISOString().slice(0, 19) + 'Z') +
    el('DataOd', `${year}-01-01`) +
    el('DataDo', `${year}-12-31`) +
    el('KodUrzedu', s.taxOffice) +
    '</Naglowek>'
  )
}

function counterparty(r: KpirRow) {
  const nip = (r.nip || '').replace(/\s/g, '')
  return (nip ? el('K_4A', r.country || 'PL') + el('K_4B', nip) : '')
}

/** JPK_PKPIR(3) z księgi za rok. */
export function buildJpkPkpir(book: KpirBook, s: JpkSubjectInput, purpose: 1 | 2 = 1): { xml: string; rows: number; revenue: number } {
  const rows = book.rows.filter(r => !r.excluded)
  const t = book.months.reduce(
    (a, m) => ({ revenue: a.revenue + m.k9, costs: a.costs + m.k10 + m.k11 + m.k14 }),
    { revenue: 0, costs: 0 },
  )
  const invStart = book.settings.inventory_start ?? 0
  const invEnd = book.settings.inventory_end ?? 0
  const costs = t.costs + invStart - invEnd
  const income = t.revenue - costs
  const extra = s.kasowyPit ? '<Kasowy_PIT>1</Kasowy_PIT>' : ''
  const lines = rows
    .map(r => {
      const k9 = r.k7 + r.k8
      const k14 = r.k12 + r.k13
      return (
        '<PKPIRWiersz>' +
        `<K_1>${r.lp}</K_1>` +
        `<K_2>${r.date}</K_2>` +
        el('K_3A', cut(r.doc || 'brak')) +
        el('K_3B', r.ksef) +
        counterparty(r) +
        el('K_5A', cut(r.name || 'brak')) +
        el('K_5B', cut(r.address || 'brak')) +
        el('K_6', cut(r.description || 'brak')) +
        amtOpt('K_7', r.k7) +
        amtOpt('K_8', r.k8) +
        amtOpt('K_9', k9) +
        amtOpt('K_10', r.k10) +
        amtOpt('K_11', r.k11) +
        amtOpt('K_12', r.k12) +
        amtOpt('K_13', r.k13) +
        amtOpt('K_14', k14) +
        amtOpt('K_15', r.k15) +
        (r.k16 ? `<K_16A>${esc(cut(r.k16desc || 'Koszty B+R'))}</K_16A><K_16B>${amt(r.k16)}</K_16B>` : '') +
        el('K_17', r.notes ? cut(r.notes) : '') +
        '</PKPIRWiersz>'
      )
    })
    .join('')
  const spis = book.inventories.map(i => `<PKPIRSpis><P_5A>${i.inventory_date}</P_5A><P_5B>${amt(i.amount)}</P_5B></PKPIRSpis>`).join('')
  const xml =
    '<?xml version="1.0" encoding="UTF-8"?>' +
    `<JPK xmlns="${PKPIR_NS}" xmlns:etd="${ETD_NS}">` +
    header('JPK_PKPIR', 'JPK_PKPIR (3)', 3, book.year, s, purpose) +
    subjectXml(s, extra) +
    `<PKPIRInfo><P_1>${amt(invStart)}</P_1><P_2>${amt(invEnd)}</P_2><P_3>${amt(costs)}</P_3><P_4>${amt(income)}</P_4></PKPIRInfo>` +
    spis +
    lines +
    `<PKPIRCtrl><LiczbaWierszy>${rows.length}</LiczbaWierszy><SumaPrzychodow>${amt(t.revenue)}</SumaPrzychodow></PKPIRCtrl>` +
    '</JPK>'
  return { xml, rows: rows.length, revenue: Math.round(t.revenue * 100) / 100 }
}

/** JPK_EWP(4) z ewidencji przychodów (ryczałt) za rok. */
export function buildJpkEwp(book: KpirBook, s: JpkSubjectInput, purpose: 1 | 2 = 1): { xml: string; rows: number; revenue: number } {
  const rows = book.rows.filter(r => !r.excluded && (r.k7 || r.k8))
  let total = 0
  const lines = rows
    .map((r, i) => {
      const v = r.k7 + r.k8
      total += v
      const nip = (r.nip || '').replace(/\s/g, '')
      return (
        '<EWPWiersz>' +
        `<K_1>${i + 1}</K_1>` +
        `<K_2>${r.date}</K_2>` +
        `<K_3>${r.date}</K_3>` +
        el('K_4', cut(r.doc || 'brak')) +
        el('K_5', r.ksef) +
        (nip ? el('K_6', r.country || 'PL') + el('K_7', nip) : '') +
        `<K_8>${amt(v)}</K_8>` +
        `<K_9>${String(r.rate ?? 8.5).replace(',', '.')}</K_9>` +
        el('K_10', r.notes ? cut(r.notes) : '') +
        '</EWPWiersz>'
      )
    })
    .join('')
  const xml =
    '<?xml version="1.0" encoding="UTF-8"?>' +
    `<JPK xmlns="${EWP_NS}" xmlns:etd="${ETD_NS}">` +
    header('JPK_EWP', 'JPK_EWP (4)', 4, book.year, s, purpose) +
    subjectXml(s, s.kasowyPit ? '<Kasowy_PIT>1</Kasowy_PIT>' : '') +
    lines +
    `<EWPCtrl><LiczbaWierszy>${rows.length}</LiczbaWierszy><SumaPrzychodow>${amt(total)}</SumaPrzychodow></EWPCtrl>` +
    '</JPK>'
  return { xml, rows: rows.length, revenue: Math.round(total * 100) / 100 }
}

/** Księga jako CSV (Excel, średnik, przecinek dziesiętny). */
export function kpirCsv(book: KpirBook, ryczalt: boolean): string {
  const n = (v: number) => (v ? v.toFixed(2).replace('.', ',') : '')
  const q = (s: string | null | undefined) => `"${String(s ?? '').replace(/"/g, '""')}"`
  const rows = book.rows.filter(r => !r.excluded)
  if (ryczalt) {
    const head = 'Lp;Data wpisu;Data uzyskania przychodu;Nr dowodu;Nr KSeF;NIP kontrahenta;Kontrahent;Przychód;Stawka %;Uwagi'
    return [head, ...rows.filter(r => r.k7 || r.k8).map((r, i) => [i + 1, r.date, r.date, q(r.doc), q(r.ksef), q(r.nip), q(r.name), n(r.k7 + r.k8), String(r.rate ?? '').replace('.', ','), q(r.notes)].join(';'))].join('\r\n')
  }
  const head = 'Lp;Data;Nr dowodu;Nr KSeF;NIP;Kontrahent;Adres;Opis;7 Sprzedaż;8 Pozostałe przychody;9 Razem przychód;10 Zakup towarów;11 Koszty uboczne;12 Wynagrodzenia;13 Pozostałe wydatki;14 Razem wydatki;15;16 B+R;17 Uwagi'
  return [
    head,
    ...rows.map(r => [r.lp, r.date, q(r.doc), q(r.ksef), q(r.nip), q(r.name), q(r.address), q(r.description), n(r.k7), n(r.k8), n(r.k7 + r.k8), n(r.k10), n(r.k11), n(r.k12), n(r.k13), n(r.k12 + r.k13), n(r.k15), n(r.k16), q(r.notes)].join(';')),
  ].join('\r\n')
}
