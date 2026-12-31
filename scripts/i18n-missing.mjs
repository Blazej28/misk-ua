/**
 * Napisy interfejsu bez tłumaczenia (uk): katalog (lib/i18n/catalog.json) minus lib/i18n/static/uk.json
 * i ręczny słownik lib/i18n/dict/uk.ts. Tłumaczenia robi Claude w wątku (bez płatnego API) i dopisuje je
 * do lib/i18n/static/uk.json (dużo napisów) albo lib/i18n/source/*.tsv (poprawki, potem `pnpm i18n:dict`).
 *
 * Uruchom: `pnpm i18n:missing uk` (lista JSON na stdout, liczba na stderr). Na liście są też teksty modułów
 * tylko dla Polski i napisy już po ukraińsku – te pomijamy.
 */
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const lang = process.argv[2] || 'uk'
if (lang !== 'uk') throw new Error('Język: uk')
const textKey = s => {
  const m = s.match(/^([\s\p{P}\p{S}\d]*?)(\p{L}[\s\S]*\p{L}|\p{L})([\s\p{P}\p{S}\d]*)$/u)
  return m ? m[2].replace(/\s+/g, ' ') : null
}
const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'lib/i18n/catalog.json'), 'utf8'))
const file = JSON.parse(fs.readFileSync(path.join(ROOT, `lib/i18n/static/${lang}.json`), 'utf8'))
const src = fs.readFileSync(path.join(ROOT, `lib/i18n/dict/${lang}.ts`), 'utf8')
const body = src.slice(src.indexOf('{'), src.lastIndexOf('}') + 1)
const manual = new Function(`return (${body})`)()
const have = new Set([...Object.keys(file), ...Object.keys(manual).map(k => textKey(k) ?? k)])
const missing = catalog.keys.filter(k => !have.has(k))
console.error(`${lang}: ${missing.length} z ${catalog.keys.length} napisów bez tłumaczenia`)
process.stdout.write(JSON.stringify(missing, null, 1) + '\n')
