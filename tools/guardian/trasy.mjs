#!/usr/bin/env node
// Spis tras API: kto może wejść (identity), jakie uprawnienie (permission), czego dotyczy (scope) i czy trasa zmienia dane.
// Audyt 360° z 22.12.2026, ustalenie A02. Powstaje z kodu na żądanie, dlatego nie zapisujemy go w repo (nie może się zestarzeć).
//
//   node tools/guardian/trasy.mjs            tabela Markdown do .guardian/raporty/trasy.md i trasy.json
//   node tools/guardian/trasy.mjs --stdout   JSON na wyjście
//
// Zasad pilnuje tests/route-manifest.test.ts.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

const HANDLER =
  /^export\s+(?:async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE)\b|^export\s+const\s+(GET|POST|PUT|PATCH|DELETE)\s*=/gm
const TOP_LEVEL =
  /^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+(\w+)|^(?:export\s+)?const\s+(\w+)|^(?:export\s+)?(?:type|interface)\s+(\w+)/gm

/** Strażnicy od najmocniej zawężającego: [nazwa, identity, scope]. Pierwszy pasujący opisuje trasę. */
export const GUARDS = [
  ['requireSuperAdminUser', 'superadmin', 'cały program'],
  ['requireRealSuperAdmin', 'superadmin', 'cały program'],
  ['requireSuperAdmin', 'superadmin', 'cały program'],
  ['requireServiceAccess', 'obsługa MiSK', 'cały program'],
  ['requireHrAccessForPayroll', 'członek firmy', 'firma'],
  ['requireHrAccess', 'członek firmy', 'firma'],
  ['requireRowCompanyAccess', 'członek firmy', 'firma rekordu'],
  ['requireCompanyAccess', 'członek firmy', 'firma'],
  ['guardCompany', 'członek firmy', 'firma'],
  ['canAccessCompany', 'członek firmy', 'firma'],
  ['requireRefundAccess', 'członek firmy', 'firma'],
  ['getTeamAccess', 'członek firmy', 'firma'],
  ['timesheetAccess', 'członek firmy', 'firma'],
  ['amlContext', 'członek firmy', 'firma'],
  ['stampAccess', 'członek firmy', 'firma'],
  ['requireCompanyProtocol', 'członek firmy', 'firma rekordu'],
  ['commentAccessForRow', 'członek firmy', 'firma rekordu'],
  ['commentAccessForCompany', 'członek firmy', 'firma'],
  ['commGuard', 'członek firmy', 'firma'],
  ['loadSource', 'członek firmy', 'firma rekordu'],
  ['requireOwnProtocol', 'protokolant', 'własne rekordy'],
  ['requireWriter', 'protokolant', 'własne rekordy'],
  ['requireThreadMember', 'uczestnik rozmowy', 'rozmowa'],
  ['requireMailAccount', 'właściciel skrzynki', 'własna skrzynka'],
  ['requireMailUser', 'właściciel skrzynki', 'własna skrzynka'],
  ['requireMiskInbox', 'właściciel skrzynki', 'własna skrzynka'],
  ['requireAccountantPanel', 'biuro', 'klienci biura'],
  ['requireStaff', 'biuro', 'klienci biura'],
  ['requireDemoOwner', 'konto demo', 'firma demo'],
  ['requireOwner', 'superadmin', 'cały program'],
  ['requireSelf', 'zalogowany', 'własne konto'],
  ['cronAuthorized', 'zadanie automatyczne', 'cały program'],
  ['CRON_SECRET', 'zadanie automatyczne', 'cały program'],
  ['ADMIN_API_SECRET', 'zadanie automatyczne', 'cały program'],
  ['statsAuthorized', 'zadanie automatyczne', 'cały program'],
  ['isValidMetaSignature', 'podpis dostawcy', 'webhook'],
  ['isValidTwilioSignature', 'podpis dostawcy', 'webhook'],
  ['verifySvixSignature', 'podpis dostawcy', 'webhook'],
  ['requireUser', 'zalogowany', 'wg zapytania'],
  ['getSessionUser', 'zalogowany', 'wg zapytania'],
  ['getRealSessionUser', 'zalogowany', 'wg zapytania'],
  ['getRequestUser', 'zalogowany', 'wg zapytania'],
  ['getSession', 'zalogowany', 'wg zapytania'],
  ["NODE_ENV === 'production'", 'tylko poza produkcją', 'brak'],
]

/** Fragmenty pliku na najwyższym poziomie: nazwa → treść. */
function topLevel(src) {
  const all = [...src.matchAll(TOP_LEVEL)]
  return new Map(
    all.map((m, i) => [m[1] ?? m[2] ?? m[3], src.slice(m.index, i + 1 < all.length ? all[i + 1].index : src.length)]),
  )
}

/** Treść metody razem z lokalnymi funkcjami i stałymi, których używa (także pośrednio). */
function reachable(name, parts) {
  const seen = new Set([name])
  const queue = [name]
  let out = ''
  while (queue.length) {
    const body = parts.get(queue.shift()) ?? ''
    out += body
    for (const other of parts.keys())
      if (!seen.has(other) && new RegExp(`\\b${other}\\b`).test(body)) {
        seen.add(other)
        queue.push(other)
      }
  }
  return out
}

// Strażnik z lib/ (np. guardCompanyTools) ma uprawnienia w środku, więc czytamy też jego treść
const GUARD_NAME = /^(guard[A-Z]|require[A-Z]|commGuard$|getTeamAccess$|\w+Access(For\w+)?$|amlContext$)/
/** Tu kończy się wchodzenie w głąb: wspólne strażniki opisuje tabela GUARDS. */
const CORE = 'lib/auth/company-access.ts'
const libCache = new Map()

function libParts(file) {
  if (!libCache.has(file)) {
    const full = path.join(ROOT, file)
    const src = fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : ''
    libCache.set(file, { parts: topLevel(src), imports: guardImports(src, file) })
  }
  return libCache.get(file)
}

/** Strażnicy importowani w pliku: nazwa → plik z lib/. */
function guardImports(src, from = '') {
  const out = new Map()
  for (const m of src.matchAll(/^import\s*\{([^}]*)\}\s*from\s*'(@\/lib\/|\.\/)([^']+)'/gm)) {
    const base = m[2] === './' ? `${path.posix.dirname(from)}/${m[3]}` : `lib/${m[3]}`
    const file = [`${base}.ts`, `${base}/index.ts`].find(f => fs.existsSync(path.join(ROOT, f)))
    if (!file || file === CORE) continue
    for (const name of m[1].split(',').map(n => n.trim())) if (GUARD_NAME.test(name)) out.set(name, file)
  }
  return out
}

/** Treść strażników z lib/, których używa metoda (także strażnik w strażniku). */
export function guardBodies(body, imports, seen = new Set()) {
  const out = []
  for (const [name, file] of imports) {
    if (seen.has(name) || !new RegExp(`\\b${name}\\(`).test(body)) continue
    seen.add(name)
    const lib = libParts(file)
    const inner = reachable(name, lib.parts)
    out.push({ name, file, body: inner }, ...guardBodies(inner, lib.imports, seen))
  }
  return out
}

/** Wartości opcji strażnika, np. permission: 'hr', module: MODULE_KEY, permission: write ? ('invoices' as …) : undefined. */
function values(body, key) {
  const out = new Set()
  for (const m of body.matchAll(new RegExp(`\\b${key}:([^\\n,}]*)`, 'g'))) {
    for (const v of m[1].matchAll(/'([a-z_]+)'/g)) out.add(v[1])
    const constant = m[1].trim().match(/^[A-Z_]+$/)?.[0]
    const value = constant && body.match(new RegExp(`const ${constant}\\b[^=\\n]*=\\s*'([a-z_]+)'`))?.[1]
    if (value) out.add(value)
  }
  return out
}

/** guardCompany(firma, uprawnienie, obszar, moduł, zapis) – opcje podane po kolei. */
function positional(body) {
  const out = { permission: new Set(), view: new Set(), module: new Set() }
  for (const m of body.matchAll(/\bguardCompany\(((?:[^()]|\([^()]*\))*)\)/g)) {
    if (/\bcompanyId: string/.test(m[1])) continue
    const [permission, view, module] = m[1]
      .split(/,(?![^(]*\))/)
      .slice(1)
      .map(a => a.match(/'([a-z_]+)'/)?.[1])
    if (permission) out.permission.add(permission)
    if (view) out.view.add(view)
    else if (!permission) out.view.add('invoices')
    if (module) out.module.add(module)
  }
  // guardModule('moduł', firma, zapis, 'obszar') i guardModuleRow('moduł', 'tabela', id, zapis, 'obszar')
  for (const m of body.matchAll(/\bguardModule(?:Row)?\(\s*'([a-z_]+)'((?:[^()]|\([^()]*\))*)\)/g)) {
    const [, module, rest] = m
    out.module.add(module)
    const area = rest.match(/\b(?:true|false),\s*'([a-z_]+)'/)?.[1] ?? 'invoices'
    ;(/,\s*true\b/.test(rest) ? out.permission : out.view).add(area)
  }
  return out
}

/** Opis metod jednego pliku trasy. */
export function describeRoute(route, src) {
  const parts = topLevel(src)
  const imports = guardImports(src)
  return [...src.matchAll(HANDLER)].map(h => {
    const method = h[1] ?? h[2]
    const own = reachable(method, parts)
    const wrappers = guardBodies(own, imports)
    const body = [own, ...wrappers.map(w => w.body)].join('\n')
    const args = positional(body)
    const all = key => [...new Set([...values(body, key), ...args[key]])].sort()
    const guards = GUARDS.filter(([g]) => (/^\w+$/.test(g) ? new RegExp(`\\b${g}\\b`).test(body) : body.includes(g)))
    const [guard, identity, scope] = guards[0] ?? [null, 'publiczna', 'wg tokenu albo brak danych']
    return {
      route,
      method,
      mutation: method !== 'GET',
      identity,
      scope,
      guard,
      permission: all('permission'),
      view: all('view'),
      module: all('module'),
      wrappers: wrappers.map(w => w.name),
      wrapperFiles: wrappers.map(({ name, file }) => ({ name, file })),
    }
  })
}

export function routeManifest(root = ROOT) {
  const api = path.join(root, 'app/api')
  return fs
    .readdirSync(api, { recursive: true })
    .map(String)
    .filter(f => path.basename(f) === 'route.ts')
    .sort()
    .flatMap(f => describeRoute(path.dirname(f).split(path.sep).join('/'), fs.readFileSync(path.join(api, f), 'utf8')))
}

export function manifestMarkdown(rows) {
  const count = {}
  for (const r of rows) count[r.identity] = (count[r.identity] ?? 0) + 1
  return [
    '# Trasy API: kto, co i gdzie',
    '',
    `Metod: ${rows.length}, w tym zmieniających dane: ${rows.filter(r => r.mutation).length}.`,
    '',
    ...Object.entries(count)
      .sort((a, b) => b[1] - a[1])
      .map(([k, n]) => `- ${k}: ${n}`),
    '',
    '| Trasa | Metoda | Kto | Zakres | Uprawnienie / obszar / moduł | Strażnik |',
    '|---|---|---|---|---|---|',
    ...rows.map(
      r =>
        `| ${r.route} | ${r.method} | ${r.identity} | ${r.scope} | ${[...r.permission, ...r.view, ...r.module].join(', ') || '–'} | ${r.wrappers[0] ?? r.guard ?? '–'} |`,
    ),
    '',
  ].join('\n')
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const rows = routeManifest()
  if (process.argv.includes('--stdout')) console.log(JSON.stringify(rows, null, 1))
  else {
    const out = path.join(ROOT, '.guardian/raporty')
    fs.mkdirSync(out, { recursive: true })
    fs.writeFileSync(path.join(out, 'trasy.json'), JSON.stringify(rows, null, 1))
    fs.writeFileSync(path.join(out, 'trasy.md'), manifestMarkdown(rows))
    console.log(`${rows.length} metod → .guardian/raporty/trasy.md`)
  }
}
