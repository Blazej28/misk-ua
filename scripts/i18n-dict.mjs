/**
 * Ręczne słowniki: lib/i18n/source/*.tsv (polski, angielski, niemiecki, rosyjski, ukraiński)
 * → lib/i18n/dict/{en,de,ru,uk}.ts. Uruchom: `pnpm i18n:dict` po zmianie plików TSV.
 */
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const SRC = path.join(ROOT, 'lib/i18n/source')
const LANGS = ['en', 'de', 'ru', 'uk']
const dicts = { en: {}, de: {}, ru: {}, uk: {} }
const textKey = s => {
  const m = s.match(/^([\s\p{P}\p{S}\d]*?)(\p{L}[\s\S]*\p{L}|\p{L})([\s\p{P}\p{S}\d]*)$/u)
  return m ? m[2].replace(/\s+/g, ' ') : null
}
for (const f of fs
  .readdirSync(SRC)
  .filter(f => f.endsWith('.tsv'))
  .sort()) {
  fs.readFileSync(path.join(SRC, f), 'utf8')
    .split('\n')
    .forEach((line, i) => {
      if (!line.trim() || line.startsWith('#')) return
      const cols = line.split('\t')
      if (cols.length !== 5) throw new Error(`${f}:${i + 1}: oczekiwano 5 kolumn, jest ${cols.length}`)
      const key = textKey(cols[0].trim())
      if (!key) return
      LANGS.forEach((l, j) => {
        const t = textKey(cols[j + 1].trim()) ?? cols[j + 1].trim()
        if (t) dicts[l][key] = t
      })
    })
}
for (const l of LANGS) {
  const body = JSON.stringify(dicts[l], Object.keys(dicts[l]).sort(), 2)
  fs.writeFileSync(
    path.join(ROOT, `lib/i18n/dict/${l}.ts`),
    `// Wygenerowane przez scripts/i18n-dict.mjs z lib/i18n/source/*.tsv — nie edytuj ręcznie.\nconst dict: Record<string, string> = ${body}\nexport default dict\n`,
  )
}
console.log(`i18n: ${Object.keys(dicts.en).length} napisów w ręcznych słownikach`)
