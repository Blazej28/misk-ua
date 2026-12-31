import { isValidUaTaxId } from '@/lib/country/ua/ids'
import { cleanNip, isValidNip } from './validators'

/**
 * Podmiot trzeci na fakturze sprzedaży (FA(3) Podmiot3): odbiorca, oddział z
 * identyfikatorem wewnętrznym, jednostka JST, członek grupy VAT, płatnik itd.
 * Plik współdzielony przez formularz (przeglądarka), zapis (serwer) i XML.
 */

export const THIRD_PARTY_ROLES = [
  { code: '2', label: 'Odbiorca (oddział lub jednostka wewnętrzna nabywcy)' },
  { code: '8', label: 'JST – odbiorca (jednostka podległa gminy, powiatu)' },
  { code: '10', label: 'Członek grupy VAT – odbiorca' },
  { code: '4', label: 'Dodatkowy nabywca' },
  { code: '6', label: 'Płatnik (płaci za nabywcę)' },
  { code: '1', label: 'Faktor' },
  { code: '3', label: 'Podmiot pierwotny (przejęty lub przekształcony)' },
  { code: '5', label: 'Wystawca faktury w imieniu sprzedawcy' },
  { code: '7', label: 'JST – wystawca' },
  { code: '9', label: 'Członek grupy VAT – wystawca' },
  { code: '11', label: 'Pracownik' },
  { code: 'other', label: 'Inna rola (opisz)' },
] as const

export const THIRD_PARTY_ID_TYPES = [
  { code: 'NIP', label: 'NIP' },
  { code: 'IDWEW', label: 'Identyfikator wewnętrzny (NIP-xxxxx)' },
  { code: 'UE', label: 'Numer VAT UE' },
  { code: 'OTHER', label: 'Inny identyfikator podatkowy' },
  { code: 'NONE', label: 'Brak identyfikatora' },
] as const

export type ThirdPartyIdType = (typeof THIRD_PARTY_ID_TYPES)[number]['code']

export interface ThirdParty {
  role: string
  role_other?: string
  id_type: ThirdPartyIdType
  /** NIP albo identyfikator wewnętrzny (IDWew) */
  nip?: string
  /** Kod kraju UE (UE) albo kraj nadania identyfikatora (OTHER) */
  eu_code?: string
  /** Numer VAT UE albo inny identyfikator podatkowy */
  tax_id?: string
  name?: string
  address?: string
  postal_code?: string
  city?: string
  country?: string
  email?: string
  phone?: string
  /** Udział dodatkowego nabywcy w % */
  share?: string
  /** Numer klienta (np. w umowie z odbiorcą) */
  client_number?: string
}

export const MAX_THIRD_PARTIES = 10

export const emptyThirdParty = (): ThirdParty => ({ role: '2', id_type: 'NIP', country: 'UA' })

const ROLE_CODES: string[] = THIRD_PARTY_ROLES.map(r => r.code)
const ID_CODES: string[] = THIRD_PARTY_ID_TYPES.map(r => r.code)
const IDWEW = /^[1-9]((\d[1-9])|([1-9]\d))\d{7}-\d{5}$/

export function roleLabel(code: string, other?: string | null): string {
  if (code === 'other') return (other ?? '').trim() || 'Inna rola'
  return THIRD_PARTY_ROLES.find(r => r.code === code)?.label.replace(/ \(.*\)$/, '') ?? 'Podmiot trzeci'
}

/** Identyfikator wewnętrzny: cyfry NIP, myślnik, 5 cyfr (np. 1234567890-00001). */
export function cleanInternalId(v: unknown): string {
  const s = String(v ?? '').replace(/[^0-9-]/g, '')
  const m = s.match(/^(\d{10})-?(\d{1,5})$/)
  return m ? `${m[1]}-${m[2].padStart(5, '0')}` : s
}

const txt = (v: unknown, n: number) => (typeof v === 'string' ? v.trim().slice(0, n) : '')

/** Porządkuje listę z formularza: zostają wiersze z rolą i nazwą albo identyfikatorem. */
export function cleanThirdParties(v: unknown): ThirdParty[] {
  if (!Array.isArray(v)) return []
  const out: ThirdParty[] = []
  for (const raw of v.slice(0, MAX_THIRD_PARTIES)) {
    if (!raw || typeof raw !== 'object') continue
    const r = raw as Record<string, unknown>
    const role = ROLE_CODES.includes(String(r.role)) ? String(r.role) : '2'
    const id_type = (ID_CODES.includes(String(r.id_type)) ? String(r.id_type) : 'NIP') as ThirdPartyIdType
    const p: ThirdParty = { role, id_type }
    if (role === 'other') p.role_other = txt(r.role_other, 256)
    if (id_type === 'NIP') p.nip = cleanNip(txt(r.nip, 20))
    if (id_type === 'IDWEW') p.nip = cleanInternalId(txt(r.nip, 20))
    if (id_type === 'UE') {
      p.eu_code = txt(r.eu_code, 2).toUpperCase()
      p.tax_id = txt(r.tax_id, 30).replace(/\s/g, '').toUpperCase()
    }
    if (id_type === 'OTHER') p.tax_id = txt(r.tax_id, 50)
    p.name = txt(r.name, 512)
    p.address = txt(r.address, 512)
    p.postal_code = txt(r.postal_code, 20)
    p.city = txt(r.city, 200)
    p.country = (txt(r.country, 2) || 'UA').toUpperCase()
    if (id_type === 'OTHER') p.eu_code = txt(r.eu_code, 2).toUpperCase()
    p.email = txt(r.email, 255)
    p.phone = txt(r.phone, 16)
    if (role === '4') p.share = txt(String(r.share ?? ''), 12).replace(',', '.')
    p.client_number = txt(r.client_number, 256)
    for (const k of Object.keys(p) as (keyof ThirdParty)[]) if (p[k] === '') delete p[k]
    if (!p.name && !p.nip && !p.tax_id) continue
    out.push(p)
  }
  return out
}

/** Błędy, przez które KSeF odrzuci fakturę (sprawdzane przy wystawieniu i przed XML). */
export function thirdPartyErrors(list: ThirdParty[] | null | undefined): string[] {
  const errors: string[] = []
  ;(list ?? []).forEach((p, i) => {
    const at = (list ?? []).length > 1 ? `Podmiot trzeci ${i + 1}` : 'Podmiot trzeci'
    if (!p.name) errors.push(`${at}: podaj nazwę`)
    if (p.role === 'other' && !p.role_other) errors.push(`${at}: opisz rolę`)
    if (p.id_type === 'NIP' && !isValidUaTaxId(p.nip)) errors.push(`${at}: код ЄДРПОУ, РНОКПП або ІПН неправильний`)
    if (p.id_type === 'IDWEW' && (!IDWEW.test(p.nip ?? '') || !isValidNip((p.nip ?? '').slice(0, 10))))
      errors.push(`${at}: identyfikator wewnętrzny ma postać NIP-xxxxx, np. 1234567890-00001`)
    if (p.id_type === 'UE' && (!/^[A-Z]{2}$/.test(p.eu_code ?? '') || !p.tax_id))
      errors.push(`${at}: podaj kod kraju UE i numer VAT`)
    if (p.id_type === 'OTHER' && !p.tax_id) errors.push(`${at}: podaj identyfikator podatkowy`)
    if (p.share !== undefined) {
      const n = Number(p.share)
      if (!/^\d{1,3}(\.\d{1,6})?$/.test(p.share) || n < 0 || n > 100)
        errors.push(`${at}: udział to procent od 0 do 100`)
    }
    if (p.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(p.email)) errors.push(`${at}: nieprawidłowy e-mail`)
  })
  return errors
}

/** Identyfikator podmiotu do wydruku, np. „NIP: 123…”. */
export function thirdPartyIdText(p: ThirdParty): string {
  if (p.id_type === 'NIP' && p.nip) return `NIP: ${p.nip}`
  if (p.id_type === 'IDWEW' && p.nip) return `ID wewn.: ${p.nip}`
  if (p.id_type === 'UE' && p.tax_id) return `VAT UE: ${p.eu_code ?? ''}${p.tax_id}`
  if (p.id_type === 'OTHER' && p.tax_id) return `ID: ${p.eu_code ? p.eu_code + ' ' : ''}${p.tax_id}`
  return ''
}
