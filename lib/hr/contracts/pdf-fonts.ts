import fs from 'fs/promises'
import path from 'path'
import { formatAddress } from './templates'

/** Czcionki z polskimi znakami do PDF umów (wczytane raz na proces). */
let fontCache: { regular: Uint8Array; bold: Uint8Array } | null = null
export async function contractFonts() {
  if (fontCache) return fontCache
  const dir = path.join(process.cwd(), 'lib/hr/contracts/fonts')
  const [regular, bold] = await Promise.all([
    fs.readFile(path.join(dir, 'LiberationSans-Regular.ttf')),
    fs.readFile(path.join(dir, 'LiberationSans-Bold.ttf')),
  ])
  fontCache = { regular, bold }
  return fontCache
}

/** Adres firmy do umowy w jednej linii. */
export function companyAddress(c: Record<string, unknown>) {
  return (formatAddress(c.address as string | null) ||
    [c.street, [c.postal_code, c.city].filter(Boolean).join(' ')].filter(Boolean).join(', ')) as string
}

/** Nazwa pliku bez polskich znaków i spacji. */
export const safeFileName = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l')
    .replace(/Ł/g, 'L')
    .replace(/[^\w.-]+/g, '_')
    .replace(/_+/g, '_')
