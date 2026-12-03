/**
 * Typ pliku z rozszerzenia nazwy.
 * Safari (i niektóre foldery w Windows) przy przeciąganiu z dysku podaje pusty albo ogólny typ
 * (np. „application/octet-stream”), przez co poprawny PDF był odrzucany jako „nieobsługiwany”.
 */
const MIME_BY_EXT: Record<string, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv',
  txt: 'text/plain',
  xml: 'application/xml',
  zip: 'application/zip',
}

/** Typy, które przeglądarki podają, gdy nie znają pliku. */
const GENERIC = new Set(['', 'application/octet-stream', 'application/x-download', 'binary/octet-stream'])

/** Typ MIME z rozszerzenia nazwy pliku albo null. */
export function mimeFromName(name: string): string | null {
  const ext = name.split('.').pop()?.toLowerCase() ?? ''
  return MIME_BY_EXT[ext] ?? null
}

/**
 * Typ pliku do sprawdzenia i zapisu: podany przez przeglądarkę, a gdy jest pusty, ogólny
 * albo spoza `allowed` — odgadnięty z rozszerzenia (tylko jeśli ten mieści się w `allowed`).
 */
export function effectiveMime(file: { name: string; type: string }, allowed?: readonly string[]): string {
  const ok = (t: string) => !allowed || allowed.includes(t)
  if (!GENERIC.has(file.type) && ok(file.type)) return file.type
  const guess = mimeFromName(file.name)
  return guess && ok(guess) ? guess : file.type
}

/** Ten sam plik z poprawionym typem (bez zmiany zawartości), gdy przeglądarka podała zły. */
export function withEffectiveMime(file: File, allowed?: readonly string[]): File {
  const type = effectiveMime(file, allowed)
  return type === file.type ? file : new File([file], file.name, { type, lastModified: file.lastModified })
}
