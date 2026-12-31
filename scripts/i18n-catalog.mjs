/**
 * Katalog napisów interfejsu (polskie teksty z kodu) → lib/i18n/catalog.json.
 *
 * Serwer tłumaczy (przez SI) tylko napisy z tego katalogu, więc dane klientów
 * (nazwy firm, pozycje faktur) nigdy nie trafiają do tłumaczenia.
 * Uruchamiane przy buildzie na Vercelu i ręcznie: `node scripts/i18n-catalog.mjs`.
 */
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

// Przy buildzie lokalnym nie zmieniamy pliku w repozytorium (tylko na Vercelu)
if (process.argv.includes('--if-vercel') && !process.env.VERCEL) process.exit(0)

const require = createRequire(import.meta.url)
const ts = require('typescript')
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const DIRS = ['app', 'components', 'lib']
const SKIP_DIRS = new Set(['node_modules', '.next', 'dict'])
const SKIP_ATTR = new Set([
  'className',
  'href',
  'src',
  'id',
  'key',
  'value',
  'type',
  'name',
  'variant',
  'size',
  'side',
  'align',
  'htmlFor',
  'role',
  'inputMode',
  'autoComplete',
  'method',
  'target',
  'rel',
  'pattern',
  'accept',
  'lang',
  'dir',
  'fill',
  'stroke',
  'd',
  'viewBox',
  'xmlns',
  'sizes',
  'as',
  'orientation',
  'defaultValue',
  'step',
  'min',
  'max',
  'form',
])

function textKey(s) {
  const m = s.match(/^([\s\p{P}\p{S}\d]*?)(\p{L}[\s\S]*\p{L}|\p{L})([\s\p{P}\p{S}\d]*)$/u)
  if (!m) return null
  const key = m[2].replace(/\s+/g, ' ')
  return key.length < 2 ? null : key
}

function looksUi(s) {
  if (s.length > 500) return false
  if (/^(https?:|\/|\.\/|#|@|mailto:|use client|use server)/.test(s)) return false
  if (/[{}<>;]|=>|\$\{/.test(s)) return false
  if (/^[a-z0-9_\-.:/]+$/.test(s)) return false
  if (
    /^[\w-]+(\s[\w:/[\]().%-]+)*$/.test(s) &&
    /(^|\s)!?(flex|grid|text-|bg-|px-|py-|p-|m[trblxy]?-|h-|w-|border|rounded|items-|gap-|font-|hidden|block|inline|absolute|relative|shadow|ring|space-|justify-|truncate|min-|max-|sm:|md:|lg:|hover:|dark:)/.test(
      s,
    )
  )
    return false
  if (/\[&|data-\[|oklch|var\(--|--[a-z]/.test(s)) return false
  // Klasy CSS: większość słów z myślnikiem, dwukropkiem albo ukośnikiem
  const words = s.split(' ')
  const textual = /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/.test(s) || /^\p{Lu}\p{Ll}/u.test(s)
  if (!textual && words.length > 1 && words.filter(w => /[-:/[]/.test(w)).length / words.length > 0.4) return false
  // Pojedyncze słowo małymi literami bez polskich znaków to zwykle identyfikator (np. „status”)
  if (words.length === 1 && /^[a-z]+$/.test(s)) return false
  return /\p{L}{2}/u.test(s)
}

const out = new Set()
/** Zdania rozbite na kawałki (np. tekst z <br/> albo pogrubieniem): tłumaczymy je razem. */
const groups = new Map()
const ENTITIES = {
  nbsp: ' ',
  amp: '&',
  quot: '"',
  apos: "'",
  lt: '<',
  gt: '>',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  bdquo: '„',
  rdquo: '”',
}
const decode = s =>
  s.replace(/&(#\d+|[a-z]+);/g, (m, e) => (e[0] === '#' ? String.fromCharCode(Number(e.slice(1))) : (ENTITIES[e] ?? m)))

function keyOf(raw) {
  const s = decode(raw).replace(/\s+/g, ' ').trim()
  if (!s || !looksUi(s)) return null
  return textKey(s)
}
function add(raw) {
  const k = keyOf(raw)
  if (k) out.add(k)
  // Napis z liczbą w środku (np. „Ostatnie 30 dni”) pasuje też jako szablon
  if (k && /\d/.test(k)) out.add(k.replace(NUM_RE, '{n}'))
  return k
}

const INLINE = new Set(['br', 'b', 'strong', 'em', 'i', 'span', 'a', 'Link', 'code', 'u', 'small', 'mark', 'kbd'])
function tagName(el) {
  const t = ts.isJsxElement(el) ? el.openingElement.tagName : el.tagName
  return t.getText()
}

/** Kawałki zdania w elemencie: tekst, wstawka {…} i proste znaczniki (b, br, a…). */
function sentenceParts(node, sf) {
  const parts = []
  let ok = true
  const walk = children => {
    for (const c of children) {
      if (ts.isJsxText(c)) {
        const t = decode(c.text).replace(/\s+/g, ' ')
        if (t.trim()) parts.push({ text: t, key: keyOf(c.text) })
        else if (t) parts.push({ text: ' ' })
      } else if (ts.isJsxExpression(c)) {
        if (!c.expression) continue
        if (ts.isStringLiteral(c.expression)) parts.push({ text: c.expression.text })
        else parts.push({ text: '{…}' })
      } else if (ts.isJsxSelfClosingElement(c)) {
        if (tagName(c) === 'br') parts.push({ text: ' / ' })
        else if (INLINE.has(tagName(c))) parts.push({ text: '{…}' })
        else ok = false
      } else if (ts.isJsxElement(c)) {
        if (INLINE.has(tagName(c))) walk(c.children)
        else ok = false
      }
    }
  }
  walk(node.children)
  return ok ? parts : null
}

function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(e.name)) continue
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p)
    else if (/\.(ts|tsx)$/.test(e.name) && !/\.d\.ts$|\.test\.tsx?$/.test(e.name)) scan(p)
  }
}

const NUM_RE = /\d+(?:[., ]\d+|\s\d{3}(?!\d))*/g
/**
 * Szablon z `${…}`: wstawki traktujemy jak liczby, a liczby w środku rdzenia zamieniamy
 * na {n} — przeglądarka robi to samo z liczbami na ekranie (lib/i18n/core.ts).
 */
function templateKey(n) {
  let s = n.head.text
  for (const span of n.templateSpans) s += '1' + span.literal.text
  s = s.replace(/\s+/g, ' ').trim()
  if (!looksUi(s)) return null
  const k = textKey(s)
  return k && /\d/.test(k) ? k.replace(NUM_RE, '{n}') : null
}

function scan(file) {
  const src = fs.readFileSync(file, 'utf8')
  const sf = ts.createSourceFile(
    file,
    src,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  )
  const visit = n => {
    if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) return
    if (ts.isJsxAttribute(n) && SKIP_ATTR.has(n.name.getText(sf))) return
    if (
      (ts.isJsxElement(n) || ts.isJsxFragment(n)) &&
      !(ts.isJsxElement(n) && INLINE.has(tagName(n)) && n.parent && ts.isJsxElement(n.parent))
    ) {
      const parts = sentenceParts(n, sf)
      if (parts) {
        const keys = parts.map(p => p.key).filter(Boolean)
        if (keys.length >= 2) {
          const sentence = parts
            .map(p => p.text)
            .join('')
            .replace(/\s+/g, ' ')
            .trim()
          groups.set(sentence, [...new Set(keys)])
        }
      }
    }
    if (ts.isJsxText(n)) add(n.text)
    else if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
      const p = n.parent
      const isKey = p && ts.isPropertyAssignment(p) && p.name === n
      const isType = p && ts.isLiteralTypeNode(p)
      if (!isKey && !isType) add(n.text)
    } else if (ts.isTemplateExpression(n)) {
      const k = templateKey(n)
      if (k && /\p{L}{2}/u.test(k.replace(/\{n\}/g, ''))) out.add(k)
      add(n.head.text)
      for (const span of n.templateSpans) add(span.literal.text)
    }
    ts.forEachChild(n, visit)
  }
  visit(sf)
}

for (const d of DIRS) walk(path.join(ROOT, d))
const list = [...out].sort()
const groupList = [...groups.entries()]
  .map(([sentence, keys]) => ({ sentence, keys }))
  .sort((a, b) => a.sentence.localeCompare(b.sentence))
fs.writeFileSync(path.join(ROOT, 'lib/i18n/catalog.json'), JSON.stringify({ keys: list, groups: groupList }) + '\n')
console.log(`i18n: ${list.length} napisów, ${groupList.length} zdań w kawałkach`)
