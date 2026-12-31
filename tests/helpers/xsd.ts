import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * Walidacja plików dla urzędów oficjalnymi schematami XSD z tests/fixtures (audyt 360°, A01).
 *
 * Brak xmllint to BŁĄD testu, nigdy pominięcie: do 22.12.2026 w GitHub Actions nie było tego programu i 19 walidacji
 * faktur i JPK po cichu się pomijało przy zielonym wyniku. Pliki testów, które importują ten moduł, uruchamia też
 * osobne wymagane zadanie „fiscal-golden” (.github/workflows/sprawdzenie-pr.yml).
 */
export const FIXTURES = join(__dirname, '..', 'fixtures')
export const KEDU_XSD = join(FIXTURES, 'kedu', 'kedu_5_7.xsd')

let checked = false
function requireXmllint() {
  if (checked) return
  try {
    execFileSync('xmllint', ['--version'], { stdio: 'ignore' })
  } catch {
    throw new Error(
      'Brak programu xmllint – walidacja XSD jest obowiązkowa. Zainstaluj: apt-get install libxml2-utils (macOS: brew install libxml2).',
    )
  }
  checked = true
}

/** Błędy walidacji (komunikat xmllint) albo null, gdy plik jest zgodny ze schematem. */
export function xsdErrors(xml: string, xsd: string): string | null {
  requireXmllint()
  const f = join(mkdtempSync(join(tmpdir(), 'xsd-')), 'plik.xml')
  writeFileSync(f, xml)
  try {
    execFileSync('xmllint', ['--noout', '--nonet', '--schema', xsd, f], { stdio: 'pipe' })
    return null
  } catch (e) {
    return String((e as { stderr?: Buffer }).stderr ?? e)
  }
}
