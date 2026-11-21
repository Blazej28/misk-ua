import type { ParsedImport } from './types'
import { decodeText, parseCsv } from './text'
import { looksLikeJpk, parseJpk } from './jpk'
import type { Cell } from './tabular'

/** Wynik wczytania pliku w przeglądarce: gotowy JPK albo tabela do dopasowania kolumn. */
export type ReadResult =
  | { kind: 'jpk'; parsed: ParsedImport }
  | { kind: 'table'; format: 'csv' | 'xlsx'; rows: Cell[][] }

export const MAX_IMPORT_FILE = 20 * 1024 * 1024

export async function readImportFile(file: File): Promise<ReadResult> {
  if (file.size > MAX_IMPORT_FILE) throw new Error('Plik jest za duży (maks. 20 MB). Podziel eksport na krótsze okresy.')
  const name = file.name.toLowerCase()
  if (name.endsWith('.xls') || name.endsWith('.ods')) {
    throw new Error('Ten format arkusza nie jest obsługiwany. Otwórz plik w Excelu i zapisz jako .xlsx albo .csv.')
  }
  if (name.endsWith('.xlsx')) {
    const { readXlsx } = await import('./xlsx')
    return { kind: 'table', format: 'xlsx', rows: readXlsx(new Uint8Array(await file.arrayBuffer())) }
  }
  const bytes = new Uint8Array(await file.arrayBuffer())
  const text = decodeText(bytes)
  if (name.endsWith('.xml') || looksLikeJpk(text)) return { kind: 'jpk', parsed: parseJpk(text) }
  if (name.endsWith('.zip') || name.endsWith('.pdf')) {
    throw new Error('Wgraj plik JPK (XML), CSV albo Excel (.xlsx), a nie archiwum ani PDF.')
  }
  return { kind: 'table', format: 'csv', rows: parseCsv(text) }
}
