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
const SKIP_ATTR = new Set(['className', 'href', 'src', 'id', 'key', 'value', 'type', 'name', 'variant', 'size', 'side', 'align', 'htmlFor', 'role', 'inputMode', 'autoComplete', 'method', 'target', 'rel', 'pattern', 'accept', 'lang', 'dir', 'fill', 'stroke', 'd', 'viewBox', 'xmlns', 'sizes', 'as', 'orientation', 'defaultValue', 'step', 'min', 'max', 'form'])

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
  if (/^[\w-]+(\s[\w:/[\]().%-]+)*$/.test(s) && /(^|\s)!?(flex|grid|text-|bg-|px-|py-|p-|m[trblxy]?-|h-|w-|border|rounded|items-|gap-|font-|hidden|block|inline|absolute|relative|shadow|ring|space-|justify-|truncate|min-|max-|sm:|md:|lg:|hover:|dark:)/.test(s)) return false
  if (/\[&|data-\[|oklch|var\(--|--[a-z]/.test(s)) return false
  // Klasy CSS: większość słów z myślnikiem, dwukropkiem albo ukośnikiem
  const words = s.split(' ')
  if (words.length > 1 && words.filter(w => /[-:/[]/.test(w)).length / words.length > 0.4) return false
  // Pojedyncze słowo małymi literami bez polskich znaków to zwykle identyfikator (np. „status”)
  if (words.length === 1 && /^[a-z]+$/.test(s)) return false
  return /\p{L}{2}/u.test(s)
}

const out = new Set()
function add(raw) {
  const s = raw.replace(/\s+/g, ' ').trim()
  if (!s || !looksUi(s)) return
  const k = textKey(s)
  if (k) out.add(k)
}

function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(e.name)) continue
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p)
    else if (/\.(ts|tsx)$/.test(e.name) && !/\.d\.ts$|\.test\.tsx?$/.test(e.name)) scan(p)
  }
}

function scan(file) {
  const src = fs.readFileSync(file, 'utf8')
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const visit = n => {
    if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) return
    if (ts.isJsxAttribute(n) && SKIP_ATTR.has(n.name.getText(sf))) return
    if (ts.isJsxText(n)) add(n.text)
    else if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
      const p = n.parent
      const isKey = p && ts.isPropertyAssignment(p) && p.name === n
      const isType = p && ts.isLiteralTypeNode(p)
      if (!isKey && !isType) add(n.text)
    } else if (ts.isTemplateExpression(n)) {
      add(n.head.text)
      for (const span of n.templateSpans) add(span.literal.text)
    }
    ts.forEachChild(n, visit)
  }
  visit(sf)
}

for (const d of DIRS) walk(path.join(ROOT, d))
const list = [...out].sort()
fs.writeFileSync(path.join(ROOT, 'lib/i18n/catalog.json'), JSON.stringify(list, null, 0) + '\n')
console.log(`i18n: ${list.length} napisów w katalogu`)
