/**
 * Paczka przelewów w formacie Elixir-O (import w bankowości firmowej: PKO, Pekao, mBank, ING, Santander…).
 * Jeden przelew w wierszu, pola rozdzielone przecinkiem, teksty w cudzysłowie, linie po 35 znaków łączone „|”,
 * koniec wiersza CRLF. Bez importów serwerowych.
 *
 * Kodowanie: iPKO biznes przyjmuje Elixir-O w CP852 albo ISO-8859-2 (nie Windows-1250 – polskie znaki
 * ą/ś/ź wychodzą wtedy błędnie), dlatego dla rachunku PKO BP (numer rozliczeniowy 1020…) plik jest w ISO-8859-2,
 * dla innych banków zostaje Windows-1250 (elixirEncodingFor).
 * Pole 15 (klasyfikacja): 51 zwykły przelew i ZUS, 53 podzielona płatność (MPP), 71 przelew do urzędu skarbowego.
 * Jedna paczka: maks. 5000 przelewów (ELIXIR_MAX).
 */

export interface ElixirTransfer {
  date: string // YYYY-MM-DD
  amount: number // PLN
  fromAccount: string // 26 cyfr
  fromName: string
  toAccount: string // 26 cyfr
  toName: string
  title: string
  /** zwykły (domyślnie), podzielona płatność (MPP) albo przelew podatkowy do US */
  kind?: 'normal' | 'mpp' | 'tax'
  /** MPP: kwota VAT, NIP dostawcy, numer faktury */
  mpp?: { vat: number; nip: string; invoice: string }
  /** US: typ identyfikatora (N – NIP, R – REGON, P – PESEL, 1 – dowód, 2 – paszport, 3 – inny), identyfikator, okres (np. 26M11), symbol formularza (np. VAT7, PIT4R) */
  tax?: { idType: 'N' | 'R' | 'P' | '1' | '2' | '3'; id: string; period: string; form: string }
}

export const ELIXIR_MAX = 5000

/**
 * Od 1.01.2027 czynny podatnik VAT płacący innemu czynnemu podatnikowi za fakturę z KSeF podaje w tytule
 * przelewu jej numer KSeF (przy kilku fakturach – identyfikator zbiorczy); art. 108g ustawy o VAT,
 * odpowiedź MF na interpelację nr 14672 z 8.02.2026.
 */
export const KSEF_IN_TITLE_FROM = '2027-01-01'

/**
 * Tytuł przelewu za fakturę zakupu: numer KSeF w pierwszym wierszu (35 znaków), dalej numer faktury i NIP.
 * Numer KSeF dodajemy także przed 2027 – nie szkodzi, a ułatwia dopasowanie wpłaty.
 */
export function invoiceTransferTitle(doc: string, nip?: string | null, ksefNumber?: string | null): string {
  const base = `${doc}${nip ? ` NIP ${nip}` : ''}`.trim()
  const k = clean(ksefNumber ?? '').replace(/\s/g, '')
  return k ? `${k} ${base}` : base
}

/**
 * Tytuł do skopiowania z okna „Zapłać”: zwykły przelew albo komunikat MPP. W MPP numer KSeF idzie do pola INV
 * (maks. 35 znaków), a numer faktury do TXT (maks. 33). Bez numeru KSeF zostaje sam numer faktury.
 */
export function purchaseTransferTitle(i: {
  number: string
  ksef?: string | null
  nip?: string | null
  /** kwota VAT – podana tylko dla podzielonej płatności */
  mppVat?: number
}): string {
  const k = clean(i.ksef ?? '').replace(/\s/g, '')
  if (i.mppVat !== undefined)
    return `/VAT/${plAmount(i.mppVat)}/IDC/${digits(i.nip ?? '')}/INV/${k || clean(i.number).slice(0, 35)}/TXT/${k ? clean(i.number).slice(0, 33) : ''}`
  return k ? invoiceTransferTitle(i.number, i.nip, k) : `Faktura ${i.number}`
}

/** Płatność od 1.01.2027 za fakturę bez znanego numeru KSeF – do sprawdzenia przed wysyłką paczki. */
export function needsKsefNumber(payDate: string, ksefNumber?: string | null): boolean {
  return payDate >= KSEF_IN_TITLE_FROM && !clean(ksefNumber ?? '')
}

const digits = (s: string) => (s ?? '').replace(/\D/g, '')
const clean = (s: string) =>
  (s ?? '')
    .replace(/["\r\n|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

/** Tekst strukturalny (MPP/US) cięty co 35 znaków bez względu na słowa, maks. 4 wiersze. */
function chunk35(s: string): string {
  const t = (s ?? '').replace(/["\r\n|]/g, ' ')
  const out: string[] = []
  for (let i = 0; i < t.length && out.length < 4; i += 35) out.push(t.slice(i, i + 35))
  return out.join('|')
}

const plAmount = (n: number) => (Math.round(n * 100) / 100).toFixed(2).replace('.', ',')

/** Pole 12: tytuł albo opis strukturalny MPP / US. */
export function elixirTitle(t: ElixirTransfer): string {
  if (t.kind === 'mpp' && t.mpp) {
    return chunk35(
      `/VAT/${plAmount(t.mpp.vat)}/IDC/${digits(t.mpp.nip)}/INV/${clean(t.mpp.invoice)}/TXT/${clean(t.title)}`,
    )
  }
  if (t.kind === 'tax' && t.tax) {
    return chunk35(
      `/TI/${t.tax.idType}${clean(t.tax.id).replace(/\s/g, '')}/OKR/${clean(t.tax.period)}/SFP/${clean(t.tax.form)}/TXT/${clean(t.title)}`,
    )
  }
  return split35(t.title)
}

const classification = (t: ElixirTransfer) => (t.kind === 'mpp' ? '53' : t.kind === 'tax' ? '71' : '51')

/** Dzieli tekst na maks. `lines` wierszy po 35 znaków, łączy „|”. */
export function split35(s: string, lines = 4): string {
  const words = clean(s).split(' ')
  const out: string[] = ['']
  for (const w of words) {
    const cur = out[out.length - 1]
    if ((cur ? cur.length + 1 : 0) + w.length <= 35) out[out.length - 1] = cur ? `${cur} ${w}` : w
    else if (out.length < lines) out.push(w.slice(0, 35))
    else break
  }
  return out.filter(Boolean).join('|')
}

export function validateTransfer(t: ElixirTransfer): string | null {
  if (digits(t.fromAccount).length !== 26) return 'Rachunek nadawcy musi mieć 26 cyfr'
  if (digits(t.toAccount).length !== 26) return `Brak poprawnego rachunku odbiorcy (${t.toName})`
  if (!(t.amount > 0)) return `Kwota musi być dodatnia (${t.toName})`
  if (!clean(t.toName)) return 'Brak nazwy odbiorcy'
  if (!clean(t.title) && t.kind !== 'tax') return `Brak tytułu przelewu (${t.toName})`
  if (t.kind === 'mpp') {
    if (!t.mpp) return `Brak danych podzielonej płatności (${t.toName})`
    if (!(t.mpp.vat > 0) || t.mpp.vat > t.amount)
      return `Kwota VAT musi być dodatnia i nie większa niż kwota przelewu (${t.toName})`
    if (digits(t.mpp.nip).length !== 10) return `NIP dostawcy w podzielonej płatności musi mieć 10 cyfr (${t.toName})`
    if (!clean(t.mpp.invoice)) return `Brak numeru faktury w podzielonej płatności (${t.toName})`
    if (elixirTitle(t).replace(/\|/g, '').length > 140)
      return `Opis podzielonej płatności przekracza 140 znaków (${t.toName})`
  }
  if (t.kind === 'tax') {
    if (!t.tax) return `Brak danych przelewu podatkowego (${t.toName})`
    if (!clean(t.tax.id)) return 'Brak identyfikatora płatnika w przelewie do US'
    if (!clean(t.tax.period)) return 'Brak okresu w przelewie do US'
    if (!clean(t.tax.form)) return 'Brak symbolu formularza w przelewie do US'
  }
  return null
}

/** Błąd całej paczki (pusta albo ponad limit banku) albo null. */
export function validateBatch(transfers: ElixirTransfer[]): string | null {
  if (!transfers.length) return 'Paczka jest pusta'
  if (transfers.length > ELIXIR_MAX)
    return `Paczka ma ${transfers.length} przelewów – bank przyjmuje maks. ${ELIXIR_MAX} w jednym pliku. Podziel ją na mniejsze.`
  return null
}

export function elixirLine(t: ElixirTransfer): string {
  const from = digits(t.fromAccount)
  const to = digits(t.toAccount)
  const grosze = Math.round(t.amount * 100)
  return [
    '110',
    t.date.replace(/-/g, ''),
    String(grosze),
    from.slice(2, 10),
    '0',
    `"${from}"`,
    `"${to}"`,
    `"${split35(t.fromName)}"`,
    `"${split35(t.toName)}"`,
    '0',
    to.slice(2, 10),
    `"${elixirTitle(t)}"`,
    '""',
    '""',
    `"${classification(t)}"`,
  ].join(',')
}

export function elixirFile(transfers: ElixirTransfer[]): string {
  return transfers.map(elixirLine).join('\r\n') + '\r\n'
}

const CP1250: Record<string, number> = {
  ą: 0xb9,
  ć: 0xe6,
  ę: 0xea,
  ł: 0xb3,
  ń: 0xf1,
  ó: 0xf3,
  ś: 0x9c,
  ź: 0x9f,
  ż: 0xbf,
  Ą: 0xa5,
  Ć: 0xc6,
  Ę: 0xca,
  Ł: 0xa3,
  Ń: 0xd1,
  Ó: 0xd3,
  Ś: 0x8c,
  Ź: 0x8f,
  Ż: 0xaf,
}

/** Kodowanie Windows-1250 (polskie znaki; inne znaki spoza ASCII zamieniamy na „?”). */
export function toCp1250(s: string): Uint8Array {
  const out = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    const c = ch.charCodeAt(0)
    out[i] = c < 0x80 ? c : (CP1250[ch] ?? 0x3f)
  }
  return out
}

const ISO_8859_2: Record<string, number> = {
  ą: 0xb1,
  ć: 0xe6,
  ę: 0xea,
  ł: 0xb3,
  ń: 0xf1,
  ó: 0xf3,
  ś: 0xb6,
  ź: 0xbc,
  ż: 0xbf,
  Ą: 0xa1,
  Ć: 0xc6,
  Ę: 0xca,
  Ł: 0xa3,
  Ń: 0xd1,
  Ó: 0xd3,
  Ś: 0xa6,
  Ź: 0xac,
  Ż: 0xaf,
}

/** Kodowanie ISO-8859-2 (wymagane przez iPKO biznes; inne znaki spoza ASCII zamieniamy na „?”). */
export function toIso88592(s: string): Uint8Array {
  const out = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    const c = ch.charCodeAt(0)
    out[i] = c < 0x80 ? c : (ISO_8859_2[ch] ?? 0x3f)
  }
  return out
}

/** PKO BP (numer rozliczeniowy 1020…) → ISO-8859-2, pozostałe banki → Windows-1250. */
export function elixirEncodingFor(fromAccount: string): 'iso-8859-2' | 'windows-1250' {
  return digits(fromAccount).slice(2, 6) === '1020' ? 'iso-8859-2' : 'windows-1250'
}

/** Gotowy plik .pli: bajty w kodowaniu banku nadawcy + typ MIME z charsetem. */
export function elixirBlobParts(transfers: ElixirTransfer[]): { bytes: Uint8Array; type: string } {
  const enc = elixirEncodingFor(transfers[0]?.fromAccount ?? '')
  const text = elixirFile(transfers)
  return { bytes: enc === 'iso-8859-2' ? toIso88592(text) : toCp1250(text), type: `text/plain;charset=${enc}` }
}
