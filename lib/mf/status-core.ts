import { edekStatusKind, isEdekSource } from '@/lib/edeklaracje/gateway'
import { statusKind } from './gateway'

/** Po tylu godzinach „brak dokumentu” (e-Deklaracje, kod 300) znaczy, że bramka go nie ma, a nie że jeszcze nie zdążyła. */
export const EDEK_MISSING_AFTER_H = 24

export const SESSION_EXPIRED =
  'Sesja wysyłki w MF wygasła, zanim dotarł cały plik – MF nie ma tego pliku. Wyślij go ponownie.'
export const EDEK_MISSING = 'Bramka e-Deklaracji nie ma tego dokumentu. Wyślij deklarację ponownie.'
export const NO_REFERENCE = 'MF nie nadało numeru wysyłki, więc plik nie został przyjęty. Wyślij go ponownie.'

/** Odpowiedź MF o wysłanym pliku → status wysyłki. „error” = MF go nie ma, można wysłać jeszcze raz. */
export function submissionStatus(
  source: string,
  code: number,
  createdAt: string | null | undefined,
  now = Date.now(),
): { status: 'done' | 'rejected' | 'sent' | 'error'; error: string | null } {
  if (isEdekSource(source)) {
    const ageH = (now - Date.parse(String(createdAt ?? ''))) / 3_600_000
    if (code === 300 && ageH >= EDEK_MISSING_AFTER_H) return { status: 'error', error: EDEK_MISSING }
    const kind = edekStatusKind(code)
    return { status: kind === 'pending' ? 'sent' : kind, error: null }
  }
  if (code === 110) return { status: 'error', error: SESSION_EXPIRED }
  const kind = statusKind(code)
  return { status: kind === 'pending' ? 'sent' : kind, error: null }
}
