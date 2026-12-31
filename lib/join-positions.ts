/** Funkcja w firmie, którą podaje osoba prosząca o dostęp (tylko informacja dla właściciela – nie nadaje uprawnień). */
export const JOIN_POSITIONS = [
  'Członek zarządu',
  'Wspólnik / współwłaściciel',
  'Prokurent',
  'Pracownik',
  'Księgowa / biuro rachunkowe',
  'Inna funkcja',
] as const

/** Krótki, bezpieczny tekst funkcji (lista albo własny wpis, do 80 znaków). */
export function cleanPosition(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const s = v
    .replace(/[\u0000-\u001f<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
  return s || null
}
