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
// MiSK Україна: pliki TSV przychodzą z wersji polskiej, więc polskie pojęcia w kolumnie ukraińskiej zamieniamy tutaj
// (poprawka przetrwa kolejną synchronizację)
const UK_FORMS = {
  фактур: {
    а: 'рахунок',
    и: 'рахунки',
    у: 'рахунок',
    і: 'рахунку',
    ою: 'рахунком',
    '': 'рахунків',
    ам: 'рахункам',
    ами: 'рахунками',
    ах: 'рахунках',
  },
  фірм: {
    а: 'компанія',
    и: 'компанії',
    у: 'компанію',
    і: 'компанії',
    ою: 'компанією',
    '': 'компаній',
    ам: 'компаніям',
    ами: 'компаніями',
    ах: 'компаніях',
  },
}
const UK_TERMS = [
  [/Немає NIP(?!\p{L})/gu, 'Немає коду'],
  [/немає NIP(?!\p{L})/gu, 'немає коду'],
  [/\(зл(?!\p{L})/gu, '(грн'],
  [/(?<!\p{L})NIP(?!\p{L})/gu, 'код'],
  [/(?<!\p{L})ZUS(?!\p{L})/gu, 'ЄСВ'],
  [/(?<!\p{L})CIT(?![\p{L}-])/gu, 'податок на прибуток'],
  [/(?<!\p{L})PIT(?![\p{L}-])/gu, 'ПДФО'],
  [/злотих/gu, 'гривень'],
  [/(\d|\}) zł(?!\p{L})/gu, '$1 грн'],
  [/MiSKA/g, 'MiSKa'],
]
const ukTerms = t => {
  let out = t
    .replace(/польською і другою/gu, 'українською і другою')
    .replace(/Sprzedawca/gu, 'Продавець')
    .replace(/PKD/gu, 'КВЕД')
    .replace(/(рахун\p{L}+)-фактур\p{L}*/giu, '$1')
    .replace(/(?<!\p{L})(фактур|фірм)(а|и|у|і|ою|ам|ами|ах|)(?!\p{L})/giu, (m, stem, end) => {
      const v = UK_FORMS[stem.toLowerCase()][end.toLowerCase()]
      return m[0] === m[0].toUpperCase() ? v[0].toUpperCase() + v.slice(1) : v
    })
  for (const [re, to] of UK_TERMS) out = out.replace(re, to)
  if (!/зарпл|оплат\p{L} праці/iu.test(out)) out = out.replace(/нетто/gu, 'без ПДВ').replace(/брутто/gu, 'з ПДВ')
  return out[0] === out[0]?.toLowerCase() && t[0] !== t[0]?.toLowerCase() ? out[0].toUpperCase() + out.slice(1) : out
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
        if (t) dicts[l][key] = l === 'uk' ? ukTerms(t) : t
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
