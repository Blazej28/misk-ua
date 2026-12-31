import type { Finding } from '@/lib/si-msk/contractor-check-core'
import { isValidEdrpou, isValidRnokpp } from '@/lib/country/ua/ids'

/**
 * UA: rejestry do „sprawdź kontrahenta”. Automatycznie nic: na czas stanu wojennego dostęp do publicznych rejestrów ДПС
 * jest ograniczony, wyszukiwarka ЄДР i Єдиний реєстр боржників nie mają darmowego API bez umowy (płatne: Opendatabot, YouControl).
 * MiSKa sprawdza więc historię płatności u tej firmy i podaje oficjalne linki do ręcznego sprawdzenia.
 */

export const URLS = {
  edr: 'https://usr.minjust.gov.ua/content/free-search',
  erb: 'https://erb.minjust.gov.ua',
  dps: 'https://cabinet.tax.gov.ua/registers',
}

/** ЄДРПОУ (8 cyfr) albo РНОКПП ФОП (10 cyfr). */
export function normalizeId(raw: string | null | undefined): string | null {
  const t = String(raw ?? '').replace(/[\s-]/g, '')
  if (/^\d{8}$/.test(t) && isValidEdrpou(t)) return t
  if (/^\d{10}$/.test(t) && isValidRnokpp(t)) return t
  return null
}

async function registry(_id: string, _name?: string): Promise<Finding[]> {
  return []
}

function manual(): Finding[] {
  return [
    {
      source: 'ЄДР (Єдиний державний реєстр) – стан: зареєстровано / припинено / банкрутство',
      url: URLS.edr,
      level: 'manual',
      text: 'безкоштовний пошук за кодом ЄДРПОУ або РНОКПП ФОП.',
    },
    {
      source: 'Єдиний реєстр боржників (виконавчі провадження)',
      url: URLS.erb,
      level: 'manual',
      text: 'безкоштовний пошук за кодом або назвою.',
    },
    {
      source: 'ДПС – реєстри (платники ПДВ, єдиного податку, боржники)',
      url: URLS.dps,
      level: 'manual',
      text: 'частина реєстрів обмежена на час воєнного стану.',
    },
  ]
}

export const COUNTRY_CHECK = {
  idLabel: 'ЄДРПОУ/РНОКПП',
  debtRegisters: 'реєстрі боржників',
  nameRegistry: 'ЄДР',
  /** ЄДР nie ma darmowego wyszukiwania po nazwie przez API */
  findByName: async (_name: string): Promise<{ name: string; id: string }[] | null> => null,
  normalizeId,
  registry,
  manual: (_id: string | null) => manual(),
}
