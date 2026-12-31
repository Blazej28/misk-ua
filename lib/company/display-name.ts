/**
 * Krótka nazwa firmy do pokazania na ekranie (nagłówki, przełącznik firm).
 * Forma prawna zamieniona na zwyczajowy skrót: „ACCOUNT BIURO RACHUNKOWE SPÓŁKA Z OGRANICZONĄ
 * ODPOWIEDZIALNOŚCIĄ” → „ACCOUNT BIURO RACHUNKOWE sp. z o.o.”.
 * Tylko do wyświetlania: w bazie, na fakturach i w dokumentach zostaje pełna nazwa.
 */

const S = 'SP[OÓ]ŁK[AIĘ]'
const ZOO = 'Z\\s+OGRANICZON[AĄ]\\s+ODPOWIEDZIALNO[SŚ]CI[AĄ]'

// Kolejność ma znaczenie: dłuższe formy (np. sp. z o.o. sp.k.) przed krótszymi.
const LEGAL_FORMS: [RegExp, string][] = [
  [new RegExp(`${S}\\s+${ZOO}\\s+${S}\\s+KOMANDYTOWO[\\s-]+AKCYJN[AĄ]`, 'giu'), 'sp. z o.o. S.K.A.'],
  [new RegExp(`${S}\\s+${ZOO}\\s+${S}\\s+KOMANDYTOW[AĄ]`, 'giu'), 'sp. z o.o. sp.k.'],
  [new RegExp(`${S}\\s+${ZOO}\\s+${S}\\s+JAWN[AĄ]`, 'giu'), 'sp. z o.o. sp.j.'],
  [new RegExp(`PROSTA\\s+${S}\\s+AKCYJN[AĄ]`, 'giu'), 'P.S.A.'],
  [new RegExp(`${S}\\s+KOMANDYTOWO[\\s-]+AKCYJN[AĄ]`, 'giu'), 'S.K.A.'],
  [new RegExp(`${S}\\s+${ZOO}`, 'giu'), 'sp. z o.o.'],
  [new RegExp(`${S}\\s+AKCYJN[AĄ]`, 'giu'), 'S.A.'],
  [new RegExp(`${S}\\s+KOMANDYTOW[AĄ]`, 'giu'), 'sp.k.'],
  [new RegExp(`${S}\\s+JAWN[AĄ]`, 'giu'), 'sp.j.'],
  [new RegExp(`${S}\\s+PARTNERSK[AĄ]`, 'giu'), 'sp.p.'],
  [new RegExp(`${S}\\s+CYWILN[AĄ]`, 'giu'), 's.c.'],
  // Zapisy już skrócone, ale niejednolite: „Sp. z o.o.”, „SP. Z O.O.”, „spółka z o.o.”
  [new RegExp(`(?:${S}|SP\\.?)\\s*Z\\s*O\\.\\s*O\\.?`, 'giu'), 'sp. z o.o.'],
]

export function displayCompanyName(name: string | null | undefined): string {
  let n = (name ?? '').replace(/\s+/g, ' ').trim()
  if (!n) return ''
  for (const [re, short] of LEGAL_FORMS) n = n.replace(re, short)
  return n
    .replace(/\s+,/g, ',')
    .replace(/\s{2,}/g, ' ')
    .trim()
}
