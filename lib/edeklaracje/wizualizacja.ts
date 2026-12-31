/**
 * Urzędowy wygląd e-deklaracji: XML zeznania + oficjalny arkusz stylów MF (styl.xsl z crd.gov.pl)
 * = ten sam formularz, który pokazuje e-Urząd Skarbowy / Twój e-PIT (do podglądu i druku do PDF).
 *
 * Arkusz leży obok schematu wzoru (http://crd.gov.pl/wzor/RRRR/MM/DD/ID/styl.xsl) i importuje wspólne
 * szablony MF. Pobieramy je przez lib/mf/crd.ts do katalogu tymczasowego (z podmianą adresów na pliki)
 * i uruchamiamy procesorem XSLT (SaxonJS – wzory MF to XSLT 1.0, a przeglądarki wycofują wbudowane XSLT).
 */
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fetchCrd } from '@/lib/mf/crd'

const ROOT = path.join(os.tmpdir(), 'mf-xsl')

/** Przestrzeń nazw korzenia deklaracji, np. http://crd.gov.pl/wzor/2026/10/13/14405/ */
export function declarationNamespace(xml: string): string | null {
  const root = xml.replace(/<\?[\s\S]*?\?>/g, '').match(/<([\w-]+:)?Deklaracja\b([^>]*)>/)
  if (!root) return null
  const prefix = root[1] ? root[1].slice(0, -1) : ''
  const attr = prefix ? `xmlns:${prefix}` : 'xmlns'
  const ns = root[2].match(new RegExp(`${attr}="([^"]+)"`))?.[1] ?? null
  return ns && /^https?:\/\/crd\.gov\.pl\/wzor\/\d{4}\/\d{2}\/\d{2}\/\d+\/$/.test(ns) ? ns : null
}

/** Adres arkusza stylów wzoru (ścieżka na crd.gov.pl). */
export const stylesheetPathFor = (ns: string) => new URL('styl.xsl', ns).pathname

const toLocal = (crdPath: string) => path.join(ROOT, crdPath)

/** Kopie wzorów MF w repozytorium (crd.gov.pl nie odpowiada serwerom spoza Polski). */
const BUNDLED = path.join(process.cwd(), 'lib', 'edeklaracje', 'crd')

/** Pusty arkusz w miejsce brakującego importu (np. wizualizacja załącznika): formularz główny i tak się pokaże. */
const STUB =
  '<?xml version="1.0" encoding="UTF-8"?><xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform"/>'

async function source(crdPath: string, required: boolean): Promise<string> {
  try {
    return await fs.readFile(path.join(BUNDLED, crdPath), 'utf8')
  } catch {
    /* nie ma kopii w repozytorium – próbujemy crd.gov.pl */
  }
  try {
    return (await fetchCrd(crdPath)).body
  } catch (e) {
    if (required) throw e
    console.warn('[wizualizacja] brak arkusza MF, pomijam:', crdPath)
    return STUB
  }
}

/** Kopiuje arkusz i wszystkie jego importy do katalogu tymczasowego. Zwraca ścieżkę pliku głównego. */
async function materialize(crdPath: string, seen = new Set<string>(), required = true): Promise<string> {
  const local = toLocal(crdPath)
  if (seen.has(crdPath)) return local
  seen.add(crdPath)
  try {
    await fs.access(local)
    return local
  } catch {
    /* brak w pamięci podręcznej funkcji */
  }
  // SaxonJS serializuje HTML 5; wzory MF deklarują HTML 4.01
  const body = (await source(crdPath, required)).replace(/(<xsl:output\b[^>]*?)\s+version="4\.01"/g, '$1')
  const deps: string[] = []
  const rewritten = body.replace(
    /(<xsl:(?:import|include)\b[^>]*\bhref=")([^"]+)(")/g,
    (_m, a: string, href: string, b: string) => {
      const abs = new URL(href, 'http://crd.gov.pl' + crdPath)
      if (abs.hostname !== 'crd.gov.pl') throw new Error(`Arkusz MF importuje plik spoza crd.gov.pl: ${href}`)
      deps.push(decodeURIComponent(abs.pathname))
      return a + 'file://' + toLocal(decodeURIComponent(abs.pathname)) + b
    },
  )
  // słowniki (urzędy skarbowe, kraje, waluty) czytane przez document('http://crd.gov.pl/...xsd')
  const lists: string[] = []
  const withLists = rewritten.replace(
    /(['"])http:\/\/crd\.gov\.pl(\/xml\/schematy\/[^'"]+\.xsd)\1/g,
    (_m, q: string, p: string) => {
      lists.push(p)
      return q + 'file://' + toLocal(p) + q
    },
  )
  for (const d of deps) await materialize(d, seen, false)
  for (const l of lists) await materializeList(l, seen)
  await fs.mkdir(path.dirname(local), { recursive: true })
  await fs.writeFile(local, withLists, 'utf8')
  return local
}

const EMPTY_SCHEMA = '<?xml version="1.0" encoding="UTF-8"?><xsd:schema xmlns:xsd="http://www.w3.org/2001/XMLSchema"/>'

/** Słownik MF jako plik; brak = pusty schemat (formularz pokaże sam kod zamiast nazwy). */
async function materializeList(crdPath: string, seen: Set<string>) {
  if (seen.has(crdPath)) return
  seen.add(crdPath)
  const local = toLocal(crdPath)
  try {
    await fs.access(local)
    return
  } catch {
    /* jeszcze nie ma */
  }
  let body = EMPTY_SCHEMA
  try {
    body = await fs.readFile(path.join(BUNDLED, crdPath), 'utf8')
  } catch {
    try {
      body = (await fetchCrd(crdPath)).body
    } catch {
      console.warn('[wizualizacja] brak słownika MF, pomijam:', crdPath)
    }
  }
  await fs.mkdir(path.dirname(local), { recursive: true })
  await fs.writeFile(local, body, 'utf8')
}

/** HTML urzędowego formularza dla XML deklaracji (bez danych autoryzujących – te nie są częścią wzoru). */
export async function renderOfficialForm(xml: string): Promise<string> {
  const ns = declarationNamespace(xml)
  if (!ns) throw new Error('To nie jest e-deklaracja według wzoru z Centralnego Repozytorium Wzorów')
  const sheet = await materialize(stylesheetPathFor(ns))
  const SaxonJS = (await import('saxon-js')).default
  const clean = xml.replace(/<(?:[\w-]+:)?DaneAutoryzujace\b[\s\S]*?<\/(?:[\w-]+:)?DaneAutoryzujace>/, '')
  const out = (await SaxonJS.XPath.evaluate(
    "transform(map{'stylesheet-location': $loc, 'source-node': parse-xml($xml), 'delivery-format': 'serialized'})?output",
    [],
    { params: { loc: 'file://' + sheet, xml: clean } },
  )) as string
  return out
}
