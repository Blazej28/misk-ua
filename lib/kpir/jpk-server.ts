import { buildKpirBook, type KpirBook } from './book'
import { buildJpkEwp, buildJpkPkpir, type JpkSubjectInput } from './jpk'
import { buildJpkStPit, type JpkStPitRow } from './jpk-st'
import { loadAssets } from '@/lib/assets/server'

/** Błąd z komunikatem dla użytkownika (brak danych do pliku). */
export class KpirJpkError extends Error {}

export function isRyczaltBook(book: KpirBook): boolean {
  return book.company.tax_form === 'ryczalt' || book.company.accounting_records === 'ewidencja_przychodow'
}

/** Dane podatnika do plików JPK ksiąg PIT (JPK_PKPIR, JPK_EWP, JPK_ST) z ustawień PIT. */
function jpkSubject(b: KpirBook): JpkSubjectInput {
  const s = b.settings
  if (b.company.legal_form === 'jdg' && !(s.owner_first_name && s.owner_last_name && s.owner_birth_date))
    throw new KpirJpkError('Uzupełnij w ustawieniach PIT imię, nazwisko i datę urodzenia właściciela (wymagane w JPK).')
  if (!s.tax_office_code) throw new KpirJpkError('Uzupełnij w ustawieniach PIT kod urzędu skarbowego.')
  return {
    nip: (b.company.nip || '').replace(/\D/g, ''),
    firstName: s.owner_first_name,
    lastName: s.owner_last_name,
    birthDate: s.owner_birth_date,
    fullName: b.company.name,
    taxOffice: s.tax_office_code,
    kasowyPit: s.kasowy_pit,
  }
}

/**
 * Plik JPK_PKPIR (KPiR) albo JPK_EWP (ryczałt) za rok – do pobrania i do wysyłki do MF.
 * Forma (KPiR czy ryczałt) wg formy opodatkowania obowiązującej w tym roku.
 */
export async function buildKpirJpkFile(
  companyId: string,
  year: number,
  purpose: 1 | 2,
  book?: KpirBook,
): Promise<{ xml: string; fileName: string; label: string; kind: 'pkpir' | 'ewp'; rows: number; revenue: number }> {
  const b = book ?? (await buildKpirBook(companyId, year))
  const ryczalt = isRyczaltBook(b)
  const nip = (b.company.nip || '').replace(/\D/g, '')
  const subject = jpkSubject(b)
  let out: ReturnType<typeof buildJpkEwp>
  try {
    out = ryczalt ? buildJpkEwp(b, subject, purpose) : buildJpkPkpir(b, subject, purpose)
  } catch (e) {
    // braki w ewidencji (ryczałt od 2027 r.: brak stawki, decyzja księgowej) – komunikat dla użytkownika
    if (ryczalt && e instanceof Error && e.message.startsWith('Ewidencji nie można wysłać'))
      throw new KpirJpkError(e.message)
    throw e
  }
  const kind = ryczalt ? 'ewp' : 'pkpir'
  const code = ryczalt ? 'JPK_EWP' : 'JPK_PKPIR'
  return {
    ...out,
    kind,
    fileName: `${code}-${nip}-${year}${purpose === 2 ? '-korekta' : ''}.xml`,
    label: `${code} ${year}${purpose === 2 ? ' (korekta)' : ''}`,
  }
}

/**
 * Plik JPK_ST za rok: ewidencja środków trwałych i WNiP do KPiR albo wykaz do ewidencji przychodów (ryczałt).
 * Dane z „Środki trwałe i wyposażenie” (bez wyposażenia).
 */
export async function buildKpirStFile(
  companyId: string,
  year: number,
  purpose: 1 | 2,
  book?: KpirBook,
): Promise<{ xml: string; fileName: string; label: string; rows: JpkStPitRow[]; warnings: string[] }> {
  const b = book ?? (await buildKpirBook(companyId, year))
  const subject = jpkSubject(b)
  const { assets } = await loadAssets(companyId)
  const out = buildJpkStPit({ subject, ryczalt: isRyczaltBook(b), year, purpose, assets })
  if (!out.rows.length)
    throw new KpirJpkError(
      `W ewidencji nie ma środków trwałych ani WNiP w ${year} r. (Środki trwałe i wyposażenie). Bez składników pliku JPK_ST się nie wysyła.`,
    )
  return {
    ...out,
    fileName: `JPK_ST-${subject.nip}-${year}${purpose === 2 ? '-korekta' : ''}.xml`,
    label: `JPK_ST ${year}${purpose === 2 ? ' (korekta)' : ''}`,
  }
}
