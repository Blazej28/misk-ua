/**
 * Zgłoszenia do ubezpieczeń (ZUS ZUA) i wyrejestrowania (ZUS ZWUA) pracowników i zleceniobiorców jako dokumenty
 * KEDU 5.7 – do importu w ePłatniku razem z DRA albo osobno. Termin: 7 dni od początku / końca tytułu.
 * Pola wg broszur ZUS „ZUA” i „ZWUA” i schematu kedu_5_7.xsd. Czyste funkcje (testy: tests/zus-registration.test.ts).
 */

import { xmlEscape } from '@/lib/xml-text'

const esc = (s: string) => xmlEscape(s)
const digits = (v: string | null | undefined) => (v ?? '').replace(/\D/g, '')
function el(name: string, value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return ''
  return `<${name}>${esc(String(value))}</${name}>`
}
const block = (name: string, inner: string) => (inner ? `<${name}>${inner}</${name}>` : '')
const cut = (s: string | null | undefined, n: number) => (s ?? '').trim().slice(0, n) || null

/** Oddziały wojewódzkie NFZ (kod do bloku „obowiązkowe ubezpieczenie zdrowotne”). */
export const NFZ_BRANCHES = [
  { code: '01R', label: 'Dolnośląski' },
  { code: '02R', label: 'Kujawsko-Pomorski' },
  { code: '03R', label: 'Lubelski' },
  { code: '04R', label: 'Lubuski' },
  { code: '05R', label: 'Łódzki' },
  { code: '06R', label: 'Małopolski' },
  { code: '07R', label: 'Mazowiecki' },
  { code: '08R', label: 'Opolski' },
  { code: '09R', label: 'Podkarpacki' },
  { code: '10R', label: 'Podlaski' },
  { code: '11R', label: 'Pomorski' },
  { code: '12R', label: 'Śląski' },
  { code: '13R', label: 'Świętokrzyski' },
  { code: '14R', label: 'Warmińsko-Mazurski' },
  { code: '15R', label: 'Wielkopolski' },
  { code: '16R', label: 'Zachodniopomorski' },
] as const
export const isNfzCode = (v: unknown): v is string => NFZ_BRANCHES.some(b => b.code === v)

export interface Address {
  postalCode?: string | null
  city?: string | null
  commune?: string | null
  street?: string | null
  house?: string | null
  flat?: string | null
  phone?: string | null
}

/** „Gdańsk, Myśliwska 101a / 14” albo „80-001 Gdańsk, ul. Długa 5/3” → części adresu (bez gwarancji – do sprawdzenia). */
export function parseAddress(text: string | null | undefined): Address | null {
  const t = (text ?? '').trim()
  if (!t) return null
  const postal = /\b(\d{2})-?(\d{3})\b/.exec(t)
  const rest = postal ? t.replace(postal[0], '').trim() : t
  const [cityPart, ...streetParts] = rest.split(',').map(s => s.trim())
  const streetRaw = streetParts.join(', ').replace(/^(ul\.|ulica|al\.|aleja|os\.|pl\.)\s*/i, '')
  const m = /^(.*?)[\s]+(\d+[A-Za-z]?(?:\/\d+[A-Za-z]?)?)(?:\s*(?:\/|m\.?|lok\.?)\s*(\w+))?$/.exec(streetRaw)
  let street: string | null = streetRaw || null
  let house: string | null = null
  let flat: string | null = null
  if (m) {
    street = m[1].trim() || null
    const h = m[2].split('/')
    house = h[0]
    flat = m[3] ?? h[1] ?? null
  } else if (/^\d+\w?$/.test(streetRaw)) {
    street = null
    house = streetRaw
  }
  return {
    postalCode: postal ? postal[1] + postal[2] : null,
    city: cityPart || null,
    commune: cityPart || null,
    street,
    house: house?.toUpperCase() ?? null,
    flat,
  }
}

/** Płeć z PESEL (przedostatnia cyfra parzysta = K). */
export function sexFromPesel(pesel: string | null | undefined): 'K' | 'M' | null {
  const p = digits(pesel)
  return p.length === 11 ? (Number(p[9]) % 2 === 1 ? 'M' : 'K') : null
}

export interface RegistrationPerson {
  pesel: string
  lastName: string
  firstName: string
  birthDate?: string | null
  citizenship?: string | null
  /** kod tytułu: 0110 pracownik, 0411 zleceniobiorca */
  titleCode: string
  address?: Address | null
  /** zleceniobiorca chce dobrowolne chorobowe (blok VIII, pole 05 i data w 06) */
  voluntarySickness?: boolean
  /** gdy brak PESEL: 1 dowód osobisty, 2 paszport (pesel zawiera wtedy serię i numer) */
  idType?: 'P' | '1' | '2'
  /** cyfry 5 i 6 kodu tytułu: prawo do emerytury/renty, stopień niepełnosprawności */
  pensionDigit?: string
  disabilityDigit?: string
}

export interface Payer {
  nip: string
  regon?: string | null
  pesel?: string | null
  shortName: string
  lastName?: string | null
  firstName?: string | null
  birthDate?: string | null
}

function payerBlock(p: Payer): string {
  return (
    el('p1', digits(p.nip)) +
    el('p2', digits(p.regon) || null) +
    el('p3', digits(p.pesel) || null) +
    el('p6', cut(p.shortName, 31)) +
    el('p7', cut(p.lastName, 31)) +
    el('p8', cut(p.firstName, 22)) +
    el('p9', p.birthDate || null)
  )
}

const personBlock = (x: RegistrationPerson) =>
  (x.idType && x.idType !== 'P' ? el('p3', x.idType) + el('p4', cut(x.pesel, 9)) : el('p1', digits(x.pesel))) +
  el('p5', cut(x.lastName, 31)) +
  el('p6', cut(x.firstName, 22)) +
  el('p7', x.birthDate || null)

const titleBlock = (code: string, x?: RegistrationPerson) =>
  block('p1', el('p1', code) + el('p2', x?.pensionDigit ?? '0') + el('p3', x?.disabilityDigit ?? '0'))

function addressBlock(a: Address | null | undefined): string {
  if (!a) return ''
  return (
    el('p1', /^\d{5}$/.test(digits(a.postalCode)) ? digits(a.postalCode) : null) +
    el('p2', cut(a.city, 26)) +
    el('p3', cut(a.commune ?? a.city, 26)) +
    el('p4', cut(a.street, 30)) +
    el('p5', cut(a.house, 7)) +
    el('p6', cut(a.flat, 7)) +
    el('p7', cut(digits(a.phone), 12))
  )
}

/**
 * ZUS ZUA: zgłoszenie do ubezpieczeń społecznych i zdrowotnego od `from` (YYYY-MM-DD).
 * Pracownik: emerytalne, rentowe, chorobowe, wypadkowe. Zleceniobiorca: emerytalne, rentowe, wypadkowe
 * oraz dobrowolne chorobowe w bloku VIII, gdy zaznaczone w Kadrach. Adres w bloku XI (zameldowania).
 */
export function buildZua(
  p: { payer: Payer; person: RegistrationPerson; from: string; nfz: string; filledOn: string },
  idDokumentu = 1,
): string {
  const x = p.person
  const employee = x.titleCode.startsWith('01')
  const pl = !x.citizenship || /^(pl|polskie|polska)$/i.test(x.citizenship)
  return (
    `<ZUSZUA id_dokumentu="${idDokumentu}">` +
    block('I', el('p1', '1')) +
    block('II', payerBlock(p.payer)) +
    block('III', personBlock(x)) +
    block('IV', el('p3', pl ? null : cut(x.citizenship, 22)) + el('p4', sexFromPesel(x.pesel))) +
    block('V', titleBlock(x.titleCode, x)) +
    block('VI', el('p1', p.from) + el('p2', '1') + el('p3', '1') + (employee ? el('p4', '1') : '') + el('p5', '1')) +
    block('VII', el('p1', p.from) + el('p2', p.nfz)) +
    (!employee && x.voluntarySickness ? block('VIII', el('p5', '1') + el('p6', p.from)) : '') +
    block('XI', addressBlock(x.address)) +
    block('XIV', el('p1', p.filledOn)) +
    '</ZUSZUA>'
  )
}

/**
 * ZUS ZZA: zgłoszenie tylko do ubezpieczenia zdrowotnego – np. zleceniobiorca, który ma inny tytuł do ubezpieczeń
 * społecznych (etat co najmniej za minimalne wynagrodzenie, własna firma).
 */
export function buildZza(
  p: { payer: Payer; person: RegistrationPerson; from: string; nfz: string; filledOn: string },
  idDokumentu = 1,
): string {
  const x = p.person
  const pl = !x.citizenship || /^(pl|polskie|polska)$/i.test(x.citizenship)
  return (
    `<ZUSZZA id_dokumentu="${idDokumentu}">` +
    block('I', el('p1', '1')) +
    block('II', payerBlock(p.payer)) +
    block('III', personBlock(x)) +
    block(
      'IV',
      el('p3', pl ? null : cut(x.citizenship, 22)) +
        el('p4', sexFromPesel(x.idType && x.idType !== 'P' ? '' : x.pesel)),
    ) +
    block('V', titleBlock(x.titleCode, x)) +
    block('VI', el('p1', p.from) + el('p2', p.nfz)) +
    block('VIII', addressBlock(x.address)) +
    block('XI', el('p1', p.filledOn)) +
    '</ZUSZZA>'
  )
}

/** ZUS ZWUA: wyrejestrowanie z ubezpieczeń z powodu ustania tytułu (kod 100) od dnia następnego po końcu umowy. */
export function buildZwua(
  p: { payer: Payer; person: RegistrationPerson; lastDay: string; filledOn: string },
  idDokumentu = 1,
): string {
  const x = p.person
  return (
    `<ZUSZWUA id_dokumentu="${idDokumentu}">` +
    block('I', el('p1', '1')) +
    block('II', payerBlock(p.payer)) +
    block('III', personBlock(x)) +
    block('IV', titleBlock(x.titleCode, x) + el('p2', dayAfter(p.lastDay)) + el('p3', '100')) +
    block('VI', el('p1', p.filledOn)) +
    '</ZUSZWUA>'
  )
}

export function dayAfter(date: string): string {
  const d = new Date(`${date}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

/** Termin złożenia: 7 dni od powstania (albo ustania) obowiązku. */
export function registrationDeadline(date: string): string {
  const d = new Date(`${date}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + 7)
  return d.toISOString().slice(0, 10)
}

export function validateRegistration(p: { payer: Payer; person: RegistrationPerson }): string[] {
  const err: string[] = []
  const who = `${p.person.firstName} ${p.person.lastName}`.trim()
  if (!/^\d{10}$/.test(digits(p.payer.nip))) err.push('Firma nie ma poprawnego NIP')
  const doc = p.person.idType && p.person.idType !== 'P'
  if (doc ? !/^[A-Z0-9]{3,9}$/.test(p.person.pesel) : !/^\d{11}$/.test(digits(p.person.pesel)))
    err.push(
      doc
        ? `${who}: seria i numer dokumentu – od 3 do 9 liter i cyfr`
        : `${who}: brak PESEL (cudzoziemiec bez PESEL: rodzaj i numer dokumentu w „Dane do ZUS” w Kadrach)`,
    )
  if (doc && !p.person.birthDate) err.push(`${who}: przy dokumencie zamiast PESEL potrzebna data urodzenia`)
  if (!p.person.lastName.trim() || !p.person.firstName.trim()) err.push(`${who || 'Osoba'}: brak imienia lub nazwiska`)
  return err
}

export function registrationFileName(month: string, nip: string): string {
  return `ZGLOSZENIA_${month}_${digits(nip)}.xml`
}
