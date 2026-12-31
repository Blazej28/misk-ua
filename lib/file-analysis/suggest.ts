import type { DataTable, Value } from './types'
import { isEmpty, key, norm, toDate, toNum } from './values'

/**
 * „MiSKa podpowiada” – zanim użytkownik coś napisze: rozpoznanie, co to za plik (wyciąg bankowy, faktury,
 * lista płac, zapisy księgowe), szybki przegląd danych (duplikaty numerów, brakujące kwoty, brutto ≠ netto + VAT,
 * przelewy od 15 000 zł) i gotowe polecenia z prawdziwymi nazwami kolumn z pliku.
 * Wszystko liczy się w przeglądarce, bez AI i bez wysyłania pliku.
 */

export type FileKind = 'bank' | 'invoices' | 'payroll' | 'ledger' | 'generic'

export interface Suggestion {
  /** krótki napis na przycisku */
  label: string
  /** pełne polecenie wysyłane do MiSKI */
  prompt: string
  /** co MiSKa zauważyła w pliku (np. „3 numery występują kilka razy”) – wtedy podpowiedź idzie pierwsza */
  finding?: string
}

/** Role kolumn rozpoznane po nagłówku (bez wielkości liter i polskich znaków). */
interface Roles {
  date?: string
  amount?: string
  gross?: string
  net?: string
  vat?: string
  party?: string
  doc?: string
  nip?: string
  title?: string
  person?: string
  account?: string
  debit?: string
  credit?: string
  inflow?: string
  outflow?: string
}

const ROLE_RE: [keyof Roles, RegExp][] = [
  ['gross', /\bbrutto\b|wartosc brutto|kwota brutto/],
  ['net', /\bnetto\b/],
  ['vat', /^vat\b|kwota vat|podatek vat|\bvat$/],
  ['debit', /^(wn|winien|debet|obroty wn|kwota wn)$/],
  ['credit', /^(ma|kredyt|obroty ma|kwota ma)$/],
  ['inflow', /uznani|wplyw|przychod/],
  ['outflow', /obciazen|wyplyw|wydat|rozchod/],
  ['nip', /\bnip\b/],
  ['doc', /(nr|numer).*(faktur|dokument|dowodu)|^(nr|numer)( dok\.?)?$|^faktura$|^dokument$|nr faktury/],
  ['date', /^(data|date)\b|data (wystawienia|operacji|ksiegowania|sprzedazy|zaplaty)/],
  ['party', /kontrahent|nabywca|sprzedawca|dostawca|odbiorca|nadawca|platnik|klient|nazwa firmy/],
  ['person', /pracownik|nazwisko|imie i nazwisko|osoba/],
  ['account', /^konto\b|nr konta|konto ksiegowe|konto rozrachunkowe/],
  ['title', /tytul|opis|szczegoly|tresc/],
  ['amount', /kwota|wartosc|suma|amount|do wyplaty|saldo/],
]

function rolesOf(t: DataTable): Roles {
  const r: Roles = {}
  t.columns.forEach((c, i) => {
    const n = norm(c).trim()
    for (const [role, re] of ROLE_RE) {
      if (r[role] || !re.test(n)) continue
      // kolumny kwot muszą zawierać liczby
      if (
        ['gross', 'net', 'vat', 'debit', 'credit', 'inflow', 'outflow', 'amount'].includes(role) &&
        !mostly(t, i, isNum)
      )
        continue
      if (role === 'date' && !mostly(t, i, v => !!toDate(v))) continue
      r[role] = c
      break
    }
  })
  return r
}

const isNum = (v: Value) => toNum(v) !== null

function mostly(t: DataTable, i: number, ok: (v: Value) => boolean): boolean {
  let filled = 0
  let good = 0
  for (const row of t.rows.slice(0, 300)) {
    const v = row[i]
    if (isEmpty(v)) continue
    filled++
    if (ok(v)) good++
  }
  return filled > 0 && good / filled >= 0.6
}

export function detectKind(t: DataTable, r: Roles = rolesOf(t)): FileKind {
  if (t.flattened) return 'payroll'
  if (r.debit && r.credit) return 'ledger'
  const names = norm(t.columns.join(' | '))
  if ((r.inflow || r.outflow || /rachunek|saldo po|nr rachunku|iban/.test(names)) && (r.title || r.amount || r.inflow))
    return 'bank'
  if ((r.gross || r.net) && (r.vat || r.doc || r.nip)) return 'invoices'
  if (r.person && /wynagr|skladk|zaliczk|do wyplaty|brutto/.test(names)) return 'payroll'
  return 'generic'
}

export const KIND_LABEL: Record<FileKind, string> = {
  bank: 'wyciąg bankowy',
  invoices: 'faktury / rejestr VAT',
  payroll: 'lista płac',
  ledger: 'zapisy księgowe (Wn/Ma)',
  generic: 'tabela',
}

const q = (c: string) => `„${c}”`
const pl = (n: number, one: string, few: string, many: string) =>
  n === 1 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? few : many

/** Ile różnych miesięcy jest w kolumnie z datą. */
function monthCount(t: DataTable, col: string): number {
  const i = t.columns.indexOf(col)
  const m = new Set<string>()
  for (const r of t.rows) {
    const d = toDate(r[i])
    if (d) m.add(d.slice(0, 7))
    if (m.size > 1) return m.size
  }
  return m.size
}

function duplicates(t: DataTable, col: string): number {
  const i = t.columns.indexOf(col)
  const seen = new Map<string, number>()
  for (const r of t.rows) {
    if (isEmpty(r[i])) continue
    const k = key(r[i])
    seen.set(k, (seen.get(k) ?? 0) + 1)
  }
  return [...seen.values()].filter(n => n > 1).length
}

function emptyCount(t: DataTable, col: string): number {
  const i = t.columns.indexOf(col)
  // pomijamy ostatni wiersz, jeśli to podsumowanie („Razem”) z pustymi polami
  return t.rows.filter(r => isEmpty(r[i]) && r.some(v => !isEmpty(v))).length
}

/** Wiersze, w których brutto ≠ netto + VAT (powyżej 1 grosza). */
function grossMismatch(t: DataTable, r: Roles): number {
  if (!r.gross || !r.net || !r.vat) return 0
  const [g, n, v] = [r.gross, r.net, r.vat].map(c => t.columns.indexOf(c))
  return t.rows.filter(row => {
    const a = toNum(row[g])
    const b = toNum(row[n])
    const c = toNum(row[v])
    return a !== null && b !== null && c !== null && Math.abs(a - b - c) > 0.011
  }).length
}

/** Kwoty co najmniej 15 000 zł (biała lista podatników VAT, mechanizm podzielonej płatności). */
function bigAmounts(t: DataTable, col: string): number {
  const i = t.columns.indexOf(col)
  return t.rows.filter(r => Math.abs(toNum(r[i]) ?? 0) >= 15000).length
}

function forTable(t: DataTable, many: boolean): Suggestion[] {
  const r = rolesOf(t)
  const kind = detectKind(t, r)
  const out: Suggestion[] = []
  const of = many ? ` w tabeli ${t.id}` : ''
  const amount = r.gross ?? r.amount ?? r.net ?? r.outflow ?? r.inflow
  const who = r.party ?? r.person ?? r.account

  // 1. Co zauważyłam w danych
  if (r.doc) {
    const d = duplicates(t, r.doc)
    if (d)
      out.push({
        label: 'Pokaż powtórzone numery',
        prompt: `Pokaż wiersze${of}, w których ${q(r.doc)} się powtarza, razem z kwotami, posortowane po ${q(r.doc)}.`,
        finding: `${d} ${pl(d, 'numer występuje', 'numery występują', 'numerów występuje')} kilka razy (${q(r.doc)})`,
      })
  }
  const mism = grossMismatch(t, r)
  if (mism && r.gross && r.net && r.vat)
    out.push({
      label: 'Sprawdź brutto = netto + VAT',
      prompt: `Dodaj kolumnę „Różnica” = ${q(r.gross)} − ${q(r.net)} − ${q(r.vat)}${of} i pokaż tylko wiersze, w których różnica nie jest zerem.`,
      finding: `w ${mism} ${pl(mism, 'wierszu', 'wierszach', 'wierszach')} brutto ≠ netto + VAT`,
    })
  if (amount) {
    const e = emptyCount(t, amount)
    if (e && e < t.rows.length)
      out.push({
        label: 'Pokaż wiersze bez kwoty',
        prompt: `Pokaż wiersze${of}, w których ${q(amount)} jest puste.`,
        finding: `${e} ${pl(e, 'wiersz nie ma', 'wiersze nie mają', 'wierszy nie ma')} kwoty (${q(amount)})`,
      })
  }
  const big = kind === 'bank' || kind === 'invoices' ? (amount ? bigAmounts(t, amount) : 0) : 0
  if (big && amount)
    out.push({
      label: 'Kwoty od 15 000 грн',
      prompt: `Pokaż wiersze${of}, w których ${q(amount)} wynosi co najmniej 15 000 грн (co do wartości bezwzględnej)${who ? `, z kolumną ${q(who)}` : ''}${r.nip ? ` i ${q(r.nip)}` : ''} – do sprawdzenia białej listy i podzielonej płatności. Dodaj wiersz RAZEM.`,
      finding: `${big} ${pl(big, 'operacja', 'operacje', 'operacji')} od 15 000 грн (biała lista, split payment)`,
    })

  // 2. Typowe pytania dla tego rodzaju pliku
  const months = r.date ? monthCount(t, r.date) : 0
  if (kind === 'bank') {
    if (r.inflow && r.outflow)
      out.push({
        label: 'Wpływy i wydatki wg miesięcy',
        prompt: `Zrób zestawienie${of} po miesiącach z ${q(r.date ?? 'Data')}: suma ${q(r.inflow)}, suma ${q(r.outflow)} i różnica. Dodaj wiersz RAZEM.`,
      })
    else if (amount && r.date)
      out.push({
        label: 'Wpływy i wydatki wg miesięcy',
        prompt: `Zrób zestawienie${of} po miesiącach z ${q(r.date)}: osobno suma wpływów (kwoty dodatnie w ${q(amount)}) i wydatków (kwoty ujemne) oraz saldo. Dodaj wiersz RAZEM.`,
      })
    if (r.party && amount)
      out.push({
        label: 'Komu płacimy najwięcej',
        prompt: `Zsumuj wydatki${of} według ${q(r.party)} i posortuj od największej kwoty. Dodaj wiersz RAZEM.`,
      })
    if (r.title)
      out.push({
        label: 'Przelewy bez numeru faktury',
        prompt: `Pokaż operacje${of}, w których ${q(r.title)} nie zawiera słów „FV”, „faktura” ani „F/” – czyli te, do których trzeba dopytać o dokument.`,
      })
  }
  if (kind === 'invoices') {
    if (r.date && months > 1)
      out.push({
        label: 'Netto, VAT, brutto wg miesięcy',
        prompt: `Zsumuj${of} ${[r.net, r.vat, r.gross]
          .filter(Boolean)
          .map(c => q(c!))
          .join(', ')} według miesiąca z ${q(r.date)}. Dodaj wiersz RAZEM.`,
      })
    if (r.party)
      out.push({
        label: `Zsumuj wg ${r.party.toLowerCase()}`,
        prompt: `Zsumuj${of} ${[r.net, r.vat, r.gross]
          .filter(Boolean)
          .map(c => q(c!))
          .join(', ')} według ${q(r.party)} i posortuj od największej kwoty. Dodaj wiersz RAZEM.`,
      })
    if (!r.nip && r.party)
      out.push({
        label: 'Kontrahenci z liczbą faktur',
        prompt: `Dla każdego ${q(r.party)}${of} policz liczbę faktur i sumę ${q(amount ?? r.party)}. Posortuj malejąco po sumie.`,
      })
  }
  if (kind === 'ledger' && r.debit && r.credit) {
    out.push({
      label: 'Saldo każdego konta',
      prompt: `Dla każdego ${q(r.account ?? 'konta')}${of} zsumuj ${q(r.debit)} i ${q(r.credit)} i policz saldo Wn − Ma. Posortuj po koncie. Dodaj wiersz RAZEM.`,
    })
    if (r.date && months > 1)
      out.push({
        label: 'Obroty wg miesięcy',
        prompt: `Zrób zestawienie obrotów${of}: wiersze to ${q(r.account ?? 'konto')}, kolumny to miesiące z ${q(r.date)}, w komórkach suma ${q(r.debit)} minus ${q(r.credit)}.`,
      })
  }
  if (kind === 'payroll') {
    const pay = t.columns.find(c => /do wyplaty/.test(norm(c)))
    out.push({
      label: 'Wypłaty na osobę',
      prompt: `Zsumuj${of} wszystkie składniki${pay ? `, a zwłaszcza ${q(pay)},` : ''} dla każdego pracownika. Dodaj wiersz RAZEM.`,
    })
  }
  if (kind === 'generic' && who && amount)
    out.push({
      label: `Zsumuj wg ${who.toLowerCase()}`,
      prompt: `Zsumuj ${q(amount)}${of} według ${q(who)} i posortuj od największej sumy. Dodaj wiersz RAZEM.`,
    })
  if (kind === 'generic' && who && amount && r.date && months > 1)
    out.push({
      label: 'Zestawienie miesięczne',
      prompt: `Zrób zestawienie${of}: wiersze to ${q(who)}, kolumny to miesiące z ${q(r.date)}, w komórkach suma ${q(amount)}.`,
    })
  return out
}

/** Kolumna wspólna dla dwóch tabel – najlepszy klucz do porównania (numer, NIP, osoba…). */
function commonKey(a: DataTable, b: DataTable): [string, string] | null {
  const ra = rolesOf(a)
  const rb = rolesOf(b)
  for (const role of ['doc', 'nip', 'person', 'account', 'party'] as const)
    if (ra[role] && rb[role]) return [ra[role]!, rb[role]!]
  const nb = new Map(b.columns.map(c => [norm(c).trim(), c]))
  for (const c of a.columns) {
    const m = nb.get(norm(c).trim())
    if (m && !/^[A-Z]{1,2}$/.test(c) && /nr|numer|nip|id|kod|symbol|nazw|konto|pracownik/.test(norm(c))) return [c, m]
  }
  return null
}

function forPair(a: DataTable, b: DataTable): Suggestion[] {
  const out: Suggestion[] = []
  if (a.flattened && b.flattened)
    return [
      {
        label: 'Porównaj obie listy płac',
        prompt: `Porównaj listy płac ${a.id} i ${b.id} po pracowniku i numerze listy we wszystkich pozycjach: składki, podatki, zdrowotne, koszty, brutto i do wypłaty. Pokaż tylko różnice.`,
        finding: 'dwa wydruki list płac – mogę porównać je pozycja po pozycji',
      },
    ]
  const ka = rolesOf(a)
  const kb = rolesOf(b)
  const amtA = ka.gross ?? ka.amount ?? ka.net ?? ka.outflow
  const amtB = kb.gross ?? kb.amount ?? kb.net ?? kb.outflow
  const k = commonKey(a, b)
  if (k)
    out.push({
      label: `Porównaj ${a.id} z ${b.id}`,
      prompt: `Porównaj ${a.id} z ${b.id} po ${k[0] === k[1] ? q(k[0]) : `${q(k[0])} = ${q(k[1])}`}${amtA && amtB ? ` i kwocie (${q(amtA)} ↔ ${q(amtB)})` : ''}. Pokaż, czego brakuje w którym pliku i gdzie kwoty się różnią.`,
      finding: `${a.id} i ${b.id} mają wspólną kolumnę ${q(k[0])}`,
    })
  const same = a.columns.length === b.columns.length && a.columns.every((c, i) => norm(c) === norm(b.columns[i]))
  if (same)
    out.push({
      label: 'Połącz w jedną tabelę',
      prompt: `Połącz ${a.id} i ${b.id} w jedną tabelę${ka.date ? `, posortuj po ${q(ka.date)}` : ''} i dodaj wiersz RAZEM.`,
      finding: `${a.id} i ${b.id} mają te same kolumny`,
    })
  // wyciąg z banku + faktury: rozliczenie płatności
  const kinds = [detectKind(a, ka), detectKind(b, kb)]
  if (kinds.includes('bank') && kinds.includes('invoices')) {
    const [bank, inv] = kinds[0] === 'bank' ? [a, b] : [b, a]
    out.push({
      label: 'Które faktury są zapłacone',
      prompt: `Sprawdź, które faktury z ${inv.id} mają przelew w wyciągu ${bank.id} (po numerze faktury w tytule przelewu albo po kontrahencie i kwocie). Pokaż faktury bez zapłaty.`,
    })
  }
  return out
}

/** Podpowiedzi dla wgranych plików: najpierw to, co MiSKa zauważyła, potem typowe pytania. Maks. `max`. */
export function suggestFor(tables: DataTable[], max = 6): Suggestion[] {
  if (!tables.length) return []
  const many = tables.length > 1
  const all: Suggestion[] = []
  if (tables.length >= 2) all.push(...forPair(tables[0], tables[1]))
  for (const t of tables.slice(0, 4)) all.push(...forTable(t, many))
  const seen = new Set<string>()
  const uniq = all.filter(s => !seen.has(s.prompt) && seen.add(s.prompt))
  return [...uniq.filter(s => s.finding), ...uniq.filter(s => !s.finding)].slice(0, max)
}
