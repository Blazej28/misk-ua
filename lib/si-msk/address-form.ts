/**
 * Forma grzecznościowa (Pan / Pani) z polskiego imienia. Bez pewności zwraca null – MiSKa pisze wtedy bezosobowo,
 * zamiast zgadywać (wcześniej zwracała się „Pani” do Piotra).
 */

const MALE_A = new Set([
  'kuba',
  'barnaba',
  'bonawentura',
  'kosma',
  'jarema',
  'zawisza',
  'dyzma',
  'juda',
  'boryna',
  'sasza',
  'misza',
  'nikita',
  'luca',
  'andrea',
])
const FEMALE_OTHER = new Set([
  'beatrycze',
  'noemi',
  'miriam',
  'nel',
  'inez',
  'karmen',
  'dagmar',
  'abigail',
  'rut',
  'ester',
  'esther',
  'carmen',
  'ingrid',
  'astrid',
  'margot',
  'rachel',
  'mercedes',
  'dolores',
  'iris',
  'lilith',
  'sigrid',
])

export function addressForm(fullName: string | null | undefined): 'Pan' | 'Pani' | null {
  const raw = (fullName ?? '').trim().split(/\s+/)[0] ?? ''
  // Zamiast imienia e-mail albo login – nie zgadujemy
  if (/[@\d_]/.test(raw)) return null
  const first = raw.toLowerCase().replace(/[^a-ząćęłńóśźż-]/g, '')
  if (!first || first.length < 2) return null
  if (MALE_A.has(first)) return 'Pan'
  if (FEMALE_OTHER.has(first)) return 'Pani'
  if (first.endsWith('a')) return 'Pani'
  return 'Pan'
}
