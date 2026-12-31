/**
 * Przekazanie plików do kreatora „Przenieś z innego programu”: ZIP z fakturami wrzucony
 * w okienku „Dodaj dokument” nie jest zwykłym dokumentem, tylko historią faktur z innego programu.
 * Pliki zostają w pamięci karty (nawigacja w aplikacji, bez przeładowania strony).
 */
let pending: File[] = []

export const isZipFile = (f: File) =>
  /\.zip$/i.test(f.name) || f.type === 'application/zip' || f.type === 'application/x-zip-compressed'

/** Zapamiętuje pliki dla kreatora importu. */
export function handOverToImport(files: File[]) {
  pending = files
}

/** Pliki przekazane do kreatora (jednorazowo). */
export function takePendingImport(): File[] {
  const out = pending
  pending = []
  return out
}

export const IMPORT_PATH = '/invoices/import'
