import type { ImportContractor, ImportDataset, ImportInvoice, ImportProduct, ParsedImport, SourceFormat } from './types'
import { contractorsFrom } from './jpk'
import { clean, normalizeNip, normalizeVatRate, parseAmount, parseDate } from './text'

/**
 * Pliki tabelaryczne (CSV / XLSX) z eksportów programów do faktur. Nazwy kolumn różnią się
 * między programami, więc kolumny są dopasowywane po synonimach, a użytkownik może je poprawić.
 */

export type Cell = string | number | boolean | Date | null | undefined

export interface FieldDef {
  key: string
  label: string
  required?: boolean
  synonyms: string[]
}

export const FIELDS: Record<ImportDataset, FieldDef[]> = {
  invoices: [
    {
      key: 'number',
      label: 'Numer faktury',
      required: true,
      synonyms: ['numerfaktury', 'nrfaktury', 'numer', 'nr', 'numerdokumentu', 'nrdokumentu', 'dokument', 'number'],
    },
    {
      key: 'issue_date',
      label: 'Data wystawienia',
      required: true,
      synonyms: ['datawystawienia', 'datadokumentu', 'data', 'wystawiona', 'issuedate'],
    },
    {
      key: 'sale_date',
      label: 'Data sprzedaży',
      synonyms: ['datasprzedazy', 'datadostawy', 'datawykonania', 'datadostawyuslugi', 'selldate'],
    },
    { key: 'due_date', label: 'Termin płatności', synonyms: ['terminplatnosci', 'termin', 'platnoscdo', 'paymentto'] },
    {
      key: 'nip',
      label: 'NIP nabywcy',
      synonyms: ['nipnabywcy', 'nipkontrahenta', 'nipklienta', 'nip', 'buyertaxno', 'taxno'],
    },
    {
      key: 'name',
      label: 'Nabywca',
      synonyms: [
        'nabywca',
        'nazwanabywcy',
        'kontrahent',
        'nazwakontrahenta',
        'klient',
        'nazwaklienta',
        'buyername',
        'client',
        'odbiorca',
      ],
    },
    { key: 'address', label: 'Adres nabywcy', synonyms: ['adresnabywcy', 'adreskontrahenta', 'adres', 'buyerstreet'] },
    {
      key: 'net',
      label: 'Kwota netto',
      synonyms: ['wartoscnetto', 'kwotanetto', 'razemnetto', 'sumanetto', 'netto', 'pricenet'],
    },
    {
      key: 'vat',
      label: 'Kwota VAT',
      synonyms: ['kwotavat', 'wartoscvat', 'sumavat', 'razemvat', 'podatek', 'vat', 'pricetax'],
    },
    {
      key: 'gross',
      label: 'Kwota brutto',
      synonyms: ['wartoscbrutto', 'kwotabrutto', 'razembrutto', 'sumabrutto', 'dozaplaty', 'brutto', 'pricegross'],
    },
    { key: 'currency', label: 'Waluta', synonyms: ['waluta', 'currency'] },
    {
      key: 'type',
      label: 'Rodzaj (VAT/korekta)',
      synonyms: ['rodzajdokumentu', 'rodzajfaktury', 'rodzaj', 'typ', 'kind'],
    },
  ],
  contractors: [
    { key: 'nip', label: 'NIP', synonyms: ['nip', 'nipkontrahenta', 'taxno', 'numernip'] },
    {
      key: 'name',
      label: 'Nazwa',
      required: true,
      synonyms: [
        'nazwa',
        'nazwafirmy',
        'pelnanazwa',
        'firma',
        'kontrahent',
        'klient',
        'name',
        'nazwakontrahenta',
        'nazwaskrocona',
      ],
    },
    {
      key: 'postal_code',
      label: 'Kod pocztowy',
      synonyms: ['kodpocztowy', 'kodpoczt', 'kod', 'postcode', 'postalcode'],
    },
    { key: 'city', label: 'Miasto', synonyms: ['miasto', 'miejscowosc', 'city', 'poczta'] },
    { key: 'address', label: 'Ulica i numer', synonyms: ['ulicainumer', 'ulicainr', 'ulica', 'adres', 'street'] },
    { key: 'country', label: 'Kraj', synonyms: ['kraj', 'country', 'kodkraju'] },
    { key: 'email', label: 'E-mail', synonyms: ['email', 'adresemail', 'mail'] },
    { key: 'phone', label: 'Telefon', synonyms: ['telefon', 'nrtelefonu', 'tel', 'phone', 'komorka'] },
  ],
  products: [
    {
      key: 'name',
      label: 'Nazwa',
      required: true,
      synonyms: ['nazwaproduktu', 'nazwatowaru', 'nazwauslugi', 'nazwa', 'produkt', 'towar', 'usluga', 'name'],
    },
    { key: 'unit', label: 'Jednostka', synonyms: ['jm', 'jednostkamiary', 'jednostka', 'miara', 'unit'] },
    {
      key: 'net_price',
      label: 'Cena netto',
      synonyms: ['cenanetto', 'cenajednostkowanetto', 'netto', 'cena', 'pricenet'],
    },
    { key: 'gross_price', label: 'Cena brutto', synonyms: ['cenabrutto', 'brutto', 'pricegross'] },
    { key: 'vat_rate', label: 'Stawka VAT', synonyms: ['stawkavat', 'stawkapodatku', 'stawka', 'vat', 'tax'] },
    { key: 'pkwiu', label: 'PKWiU', synonyms: ['pkwiu', 'kodpkwiu', 'pkwiucn', 'cn'] },
    { key: 'kind', label: 'Rodzaj (towar/usługa)', synonyms: ['rodzaj', 'typ', 'kind'] },
  ],
}

export const DATASET_LABEL: Record<ImportDataset, string> = {
  invoices: 'faktury',
  contractors: 'kontrahenci',
  products: 'produkty',
}

/** Nagłówek bez polskich znaków, wielkości liter i znaków innych niż litery/cyfry. */
export function normHeader(h: unknown): string {
  return String(h ?? '')
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]/g, '')
}

export type Mapping = Record<string, number>

function matchFields(headers: string[], fields: FieldDef[]): Mapping {
  const norm = headers.map(normHeader)
  const used = new Set<number>()
  const map: Mapping = {}
  // 1. dokładne dopasowanie, 2. nagłówek zawiera synonim (min. 5 znaków)
  for (const pass of [0, 1]) {
    for (const f of fields) {
      if (map[f.key] !== undefined && map[f.key] >= 0) continue
      let found = -1
      for (const syn of f.synonyms) {
        found = norm.findIndex(
          (h, i) => !used.has(i) && h && (pass === 0 ? h === syn : syn.length >= 5 && h.includes(syn)),
        )
        if (found >= 0) break
      }
      map[f.key] = found
      if (found >= 0) used.add(found)
    }
  }
  return map
}

const has = (m: Mapping, k: string) => (m[k] ?? -1) >= 0

function scoreDataset(m: Mapping, ds: ImportDataset): number {
  if (ds === 'invoices')
    return has(m, 'number') && has(m, 'issue_date') && (has(m, 'net') || has(m, 'gross')) ? 10 + count(m) : 0
  if (ds === 'products')
    return has(m, 'name') && (has(m, 'net_price') || has(m, 'gross_price') || has(m, 'unit')) ? 5 + count(m) : 0
  return has(m, 'name') && (has(m, 'nip') || has(m, 'city') || has(m, 'email') || has(m, 'postal_code'))
    ? 5 + count(m)
    : 0
}
const count = (m: Mapping) => Object.values(m).filter(v => v >= 0).length

export interface TableAnalysis {
  dataset: ImportDataset | null
  headerRow: number
  headers: string[]
  mapping: Mapping
}

/** Rozpoznaje wiersz nagłówka (w pierwszych 15 wierszach), rodzaj danych i dopasowanie kolumn. */
export function analyzeTable(rows: Cell[][], forced?: ImportDataset): TableAnalysis {
  let best: TableAnalysis = {
    dataset: null,
    headerRow: 0,
    headers: (rows[0] ?? []).map(c => String(c ?? '')),
    mapping: {},
  }
  let bestScore = 0
  for (let r = 0; r < Math.min(rows.length, 15); r++) {
    const headers = rows[r].map(c => String(c ?? '').trim())
    if (headers.filter(Boolean).length < 2) continue
    for (const ds of forced ? [forced] : (['invoices', 'products', 'contractors'] as ImportDataset[])) {
      const mapping = matchFields(headers, FIELDS[ds])
      const score = forced ? count(mapping) + 0.5 : scoreDataset(mapping, ds)
      if (score > bestScore) {
        bestScore = score
        best = { dataset: ds, headerRow: r, headers, mapping }
      }
    }
  }
  if (forced && !best.dataset) best.dataset = forced
  return best
}

const cell = (row: Cell[], m: Mapping, k: string): Cell => {
  const i = m[k]
  return i === undefined || i < 0 ? null : row[i]
}
const str = (row: Cell[], m: Mapping, k: string, max = 500) => clean(cell(row, m, k), max)

function invoiceType(v: string | null): string {
  const s = normHeader(v)
  if (!s) return 'VAT'
  if (s.includes('kor')) return 'KOR'
  if (s.includes('zal')) return 'ZAL'
  if (s.includes('konc') || s === 'roz') return 'ROZ'
  return 'VAT'
}

/** Buduje dane do importu z tabeli wg rozpoznanego (lub poprawionego przez użytkownika) dopasowania. */
export function buildFromTable(rows: Cell[][], a: TableAnalysis, format: SourceFormat): ParsedImport {
  const ds = a.dataset ?? 'invoices'
  const out: ParsedImport = {
    format,
    label: `${format === 'xlsx' ? 'Excel' : 'CSV'}: ${DATASET_LABEL[ds]}`,
    invoices: [],
    contractors: [],
    products: [],
    skipped: [],
    warnings: [],
  }
  const m = a.mapping
  const missing = FIELDS[ds].filter(f => f.required && !has(m, f.key))
  if (missing.length) {
    out.warnings.push(`Nie znaleziono kolumn: ${missing.map(f => f.label).join(', ')}. Wskaż je ręcznie.`)
    return out
  }
  const data = rows.slice(a.headerRow + 1)
  data.forEach((row, idx) => {
    const ref = `wiersz ${a.headerRow + idx + 2}`
    if (!row.some(c => c !== null && c !== undefined && String(c).trim() !== '')) return
    if (ds === 'invoices') {
      const inv = invoiceRow(row, m)
      if (typeof inv === 'string') out.skipped.push({ ref, reason: inv })
      else out.invoices.push(inv)
    } else if (ds === 'contractors') {
      const c = contractorRow(row, m)
      if (typeof c === 'string') out.skipped.push({ ref, reason: c })
      else out.contractors.push(c)
    } else {
      const p = productRow(row, m)
      if (typeof p === 'string') out.skipped.push({ ref, reason: p })
      else out.products.push(p)
    }
  })
  if (ds === 'invoices') {
    // Eksport z pozycjami w osobnych wierszach: ta sama faktura kilka razy — sumujemy kwoty
    out.invoices = mergeSameInvoice(out.invoices)
    out.contractors = contractorsFrom(out.invoices)
  }
  return out
}

function invoiceRow(row: Cell[], m: Mapping): ImportInvoice | string {
  const number = str(row, m, 'number', 100)
  if (!number) return 'Brak numeru faktury'
  const issue = parseDate(cell(row, m, 'issue_date'))
  if (!issue) return `Faktura ${number}: nieczytelna data wystawienia`
  let net = parseAmount(cell(row, m, 'net'))
  let vat = parseAmount(cell(row, m, 'vat'))
  let gross = parseAmount(cell(row, m, 'gross'))
  if (net === null && gross === null) return `Faktura ${number}: brak kwot`
  if (gross === null) gross = Math.round(((net ?? 0) + (vat ?? 0)) * 100) / 100
  if (net === null) net = Math.round((gross - (vat ?? 0)) * 100) / 100
  if (vat === null) vat = Math.round((gross - net) * 100) / 100
  const rawNip = str(row, m, 'nip', 40)
  return {
    invoice_type: invoiceType(str(row, m, 'type', 40)),
    number,
    issue_date: issue,
    sale_date: parseDate(cell(row, m, 'sale_date')),
    due_date: parseDate(cell(row, m, 'due_date')),
    counterparty_name: str(row, m, 'name'),
    counterparty_nip: normalizeNip(rawNip) ?? rawNip,
    counterparty_address: str(row, m, 'address'),
    net_amount: net,
    vat_amount: vat,
    gross_amount: gross,
    currency:
      (str(row, m, 'currency', 10) ?? 'UAH')
        .toUpperCase()
        .replace(/[^A-Z]/g, '')
        .slice(0, 3) || 'UAH',
    corrected_number: null,
    items: [],
  }
}

function mergeSameInvoice(list: ImportInvoice[]): ImportInvoice[] {
  const map = new Map<string, ImportInvoice>()
  for (const inv of list) {
    const key = `${inv.number}|${inv.issue_date}`
    const prev = map.get(key)
    if (!prev) {
      map.set(key, { ...inv })
      continue
    }
    // Ta sama kwota w każdym wierszu = podsumowanie powtórzone przy każdej pozycji
    if (prev.gross_amount === inv.gross_amount && prev.net_amount === inv.net_amount) continue
    prev.net_amount = Math.round((prev.net_amount + inv.net_amount) * 100) / 100
    prev.vat_amount = Math.round((prev.vat_amount + inv.vat_amount) * 100) / 100
    prev.gross_amount = Math.round((prev.gross_amount + inv.gross_amount) * 100) / 100
  }
  return [...map.values()]
}

function contractorRow(row: Cell[], m: Mapping): ImportContractor | string {
  const name = str(row, m, 'name')
  if (!name) return 'Brak nazwy kontrahenta'
  const rawNip = str(row, m, 'nip', 40)
  const nip = normalizeNip(rawNip)
  const email = str(row, m, 'email', 200)
  const country = str(row, m, 'country', 60)
  return {
    name,
    nip,
    tax_id: nip ? null : rawNip,
    address: str(row, m, 'address'),
    postal_code: str(row, m, 'postal_code', 20),
    city: str(row, m, 'city', 120),
    country: countryCode(country),
    email: email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email.toLowerCase() : null,
    phone: str(row, m, 'phone', 40),
  }
}

/** „Polska”, „PL”, puste → PL; inne dwuliterowe kody zostają; pełne nazwy innych krajów → bez zmian (max 2 litery nie da się zgadnąć). */
function countryCode(v: string | null): string {
  if (!v) return 'UA'
  const s = v.trim()
  if (/^pl$|^polska$|^poland$/i.test(s)) return 'PL'
  if (/^[a-z]{2}$/i.test(s)) return s.toUpperCase()
  return s.slice(0, 60)
}

function productRow(row: Cell[], m: Mapping): ImportProduct | string {
  const name = str(row, m, 'name', 512)
  if (!name) return 'Brak nazwy produktu'
  const vat = normalizeVatRate(cell(row, m, 'vat_rate'))
  let net = parseAmount(cell(row, m, 'net_price'))
  const gross = parseAmount(cell(row, m, 'gross_price'))
  if (net === null && gross !== null) {
    const pct = vat && /^\d+$/.test(vat) ? Number(vat) : 0
    net = Math.round((gross / (1 + pct / 100)) * 100) / 100
  }
  if (net !== null && net < 0) return `${name}: ujemna cena`
  const kind = normHeader(str(row, m, 'kind', 40))
  return {
    name,
    kind: kind.startsWith('tow') || kind.startsWith('prod') || kind === 'goods' ? 'product' : 'service',
    unit: str(row, m, 'unit', 20),
    net_price: net,
    vat_rate: vat,
    currency: 'UAH',
    pkwiu: str(row, m, 'pkwiu', 40),
  }
}
