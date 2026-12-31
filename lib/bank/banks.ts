/**
 * Główne banki w Polsce: strona logowania do bankowości firmowej i podpowiedź, jak pobrać wyciąg.
 * Adresy można nadpisać w ustawieniach konta (online_banking_url). Bez importów serwerowych.
 */
export interface BankInfo {
  key: string
  name: string
  /** numery rozliczeniowe (cyfry 3–6 numeru NRB) */
  codes: string[]
  url: string
  exportHint: string
}

export const BANKS: BankInfo[] = [
  // PKO ma dwa serwisy: iPKO (mniejsze firmy, JDG, klienci indywidualni) i iPKO biznes (firmy z umową na iPKO biznes).
  // Wejście na zły serwis kończy się stroną błędu logowania, więc przy pierwszym użyciu pytamy, z którego korzystasz.
  {
    key: 'pko-ipko',
    name: 'PKO Bank Polski (iPKO)',
    codes: ['1020'],
    url: 'https://www.ipko.pl',
    exportHint: 'Moje finanse → Historia → Pobierz / Eksportuj → MT940, CSV albo PDF',
  },
  {
    key: 'pko',
    name: 'PKO Bank Polski (iPKO biznes)',
    codes: ['1020'],
    url: 'https://www.ipkobiznes.pl',
    exportHint: 'Historia rachunku → Eksportuj → MT940 lub CSV',
  },
  {
    key: 'pekao',
    name: 'Bank Pekao (PekaoBiznes24)',
    codes: ['1240'],
    url: 'https://www.pekaobiznes24.pl',
    exportHint: 'Rachunki → Historia → Eksport (MT940 / CSV)',
  },
  {
    key: 'mbank',
    name: 'mBank',
    codes: ['1140'],
    url: 'https://online.mbank.pl',
    exportHint: 'Historia → Eksportuj → CSV lub MT940',
  },
  {
    key: 'santander',
    name: 'Erste Bank Polska, dawniej Santander (iBiznes24)',
    codes: ['1090'],
    url: 'https://www.ibiznes24.pl',
    exportHint: 'Historia → Eksport → MT940 / CSV',
  },
  {
    key: 'ing',
    name: 'ING Bank Śląski (ING Business)',
    codes: ['1050'],
    url: 'https://ingbusiness.pl',
    exportHint: 'Historia → Eksportuj → MT940 lub CSV',
  },
  {
    key: 'bnp',
    name: 'BNP Paribas (GOonline Biznes)',
    codes: ['1600', '2030', '1750'],
    url: 'https://goonline.bnpparibas.pl',
    exportHint: 'Historia → Pobierz → MT940 / CSV',
  },
  {
    key: 'millennium',
    name: 'Bank Millennium (Millenet)',
    codes: ['1160'],
    url: 'https://www.bankmillennium.pl',
    exportHint: 'Historia → Eksport → CSV / MT940',
  },
  {
    key: 'alior',
    name: 'Alior Bank',
    codes: ['2490'],
    url: 'https://system.aliorbank.pl',
    exportHint: 'Historia → Eksport → MT940 / CSV',
  },
  {
    key: 'ca',
    name: 'Credit Agricole',
    codes: ['1940'],
    url: 'https://e-ca24.credit-agricole.pl',
    exportHint: 'Historia → Eksport → CSV / MT940',
  },
  {
    key: 'citi',
    name: 'Citi Handlowy (CitiDirect)',
    codes: ['1030'],
    url: 'https://portal.citidirect.com',
    exportHint: 'Raporty → Wyciągi → MT940',
  },
  {
    key: 'velo',
    name: 'VeloBank',
    codes: ['1560'],
    url: 'https://secure.velobank.pl',
    exportHint: 'Historia → Eksport → CSV',
  },
  {
    key: 'nest',
    name: 'Nest Bank',
    codes: ['1870'],
    url: 'https://login.nestbank.pl',
    exportHint: 'Historia → Eksportuj → CSV / MT940',
  },
  {
    key: 'pocztowy',
    name: 'Bank Pocztowy',
    codes: ['1320'],
    url: 'https://www.pocztowy24.pl',
    exportHint: 'Historia → Eksport → CSV',
  },
  {
    key: 'bos',
    name: 'BOŚ Bank',
    codes: ['1540'],
    url: 'https://bosbank24.pl',
    exportHint: 'Historia → Eksport → MT940 / CSV',
  },
  {
    key: 'revolut',
    name: 'Revolut Business',
    codes: [],
    url: 'https://business.revolut.com',
    exportHint: 'Transakcje → Wyciąg → CSV',
  },
]

/** Bank po numerze rachunku (NRB/IBAN PL). */
export function bankForAccount(account: string | null | undefined): BankInfo | null {
  const a = (account ?? '').replace(/\s/g, '').replace(/^PL/i, '')
  if (!/^\d{26}$/.test(a)) return null
  const code = a.slice(2, 6)
  return BANKS.find(b => b.codes.includes(code)) ?? null
}
