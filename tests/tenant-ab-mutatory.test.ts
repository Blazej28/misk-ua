import { IS_UA } from '@/lib/country'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import path from 'node:path'
import { NextRequest } from 'next/server'
import { routeManifest } from '../tools/guardian/trasy.mjs'

/**
 * Reaudyt R4 (A02): KAŻDA trasa zmieniająca dane firmy, wywołana naprawdę przez osobę z innej firmy.
 *
 * Baza jest „usłużna”: na każde pytanie o rekord odpowiada rekordem firmy A (nikt nie odbije się od pustej tabeli),
 * a wszystkie parametry żądania wskazują firmę A. Właściciel firmy B nie może dostać sukcesu ani niczego zapisać.
 * Lista tras pochodzi ze spisu (tools/guardian/trasy.mjs), więc nowa trasa jest sprawdzana bez dopisywania testu.
 */
const h = vi.hoisted(() => ({
  user: null as null | { id: string; role: string; name: string; email: string },
  writes: [] as string[],
  network: [] as string[],
}))
const A = '00000000-0000-4000-8000-0000000000aa'
const B = '00000000-0000-4000-8000-0000000000bb'
const REC = '00000000-0000-4000-8000-0000000000c1'

type Row = Record<string, unknown>
const MEMBERS = [
  { id: 'm1', user_id: 'ownerA', company_id: A, role: 'company_owner', permissions: null },
  { id: 'm3', user_id: 'accountantA', company_id: A, role: 'accountant', permissions: null },
  { id: 'm2', user_id: 'ownerB', company_id: B, role: 'company_owner', permissions: null },
]
/** Rekord firmy A, którym baza odpowiada na każde pytanie */
const RECORD_A: Row = {
  company_id: A,
  from_company_id: A,
  payroll_list_id: REC,
  subject_type: 'Subject2',
  net_amount: 100,
  user_id: 'ownerA',
  created_by: 'ownerA',
  uploaded_by: 'ownerA',
  name: 'A',
}
/** Tabele, w których sam wiersz blokuje firmę (zawieszone biuro): „usłużny” rekord zasłoniłby kontrolę dostępu. */
const LOCKS = new Set(['office_commission_offices'])
/** Zapisy dozwolone przed odmową: dzienniki, które nie są danymi firmy. */
const LOGS = new Set(['audit_logs', 'rate_limits', 'error_logs'])

function query(table: string) {
  const eq: Row = {}
  let op = 'select'
  let ids: unknown[] = []
  const rows = (): Row[] => {
    if (LOCKS.has(table)) return []
    if (table === 'company_users')
      return MEMBERS.filter(m => Object.entries(eq).every(([k, v]) => !(k in m) || (m as Row)[k] === v))
    const owner = table === 'companies' ? eq.id : eq.company_id
    if (owner !== undefined && owner !== A)
      return owner === B && table === 'companies' ? [{ id: B, name: 'Firma B' }] : []
    if (eq.user_id !== undefined && eq.user_id !== 'ownerA') return []
    const row = { ...RECORD_A, id: table === 'companies' ? A : REC, ...eq }
    return ids.length > 1 ? ids.map(id => ({ ...row, id })) : [row]
  }
  const result = () => {
    if (op !== 'select' && !LOGS.has(table) && (op === 'insert' || op === 'upsert' || rows().length))
      h.writes.push(`${op} ${table}`)
    const data = rows()
    return { data, error: null, count: data.length }
  }
  const one = async () => ({ ...result(), data: rows()[0] ?? null })
  const q: Row = {
    eq: (k: string, v: unknown) => ((eq[k] = v), chain),
    in: (k: string, v: unknown[]) => ((eq[k] = v[0]), k === 'id' && (ids = v), chain),
    maybeSingle: one,
    single: one,
    then: (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve().then(result).then(ok, bad),
  }
  for (const w of ['insert', 'update', 'upsert', 'delete']) q[w] = () => ((op = w), chain)
  // Pozostałe filtry (is, not, order, limit…) niczego nie zawężają
  const chain: Row = new Proxy(q, { get: (t, k) => (k in t ? t[k as string] : () => chain) })
  return chain
}

vi.mock('@/lib/supabase/server', () => {
  const client = () => ({
    from: query,
    rpc: (name: string) => {
      h.writes.push(`rpc ${name}`)
      return Promise.resolve({ data: null, error: null })
    },
    auth: { getUser: async () => ({ data: { user: null }, error: null }) },
  })
  return { createServiceRoleClient: client, createClient: async () => client() }
})
vi.mock('@/lib/session', async original => ({
  ...(await original<typeof import('@/lib/session')>()),
  getSession: async () => (h.user ? { uid: h.user.id } : null),
  getSessionUser: async () => h.user,
  getRealSessionUser: async () => h.user,
  getRequestUser: async () => h.user,
}))
vi.mock('@/lib/modules/server', async original => ({
  ...(await original<typeof import('@/lib/modules/server')>()),
  moduleDisabledMessage: async () => null,
}))
// Przełącznik widoku włączony: odmowa ma wynikać z firmy, nie z wyłączonej flagi
vi.mock('@/lib/feature-flags/server', async original => ({
  ...(await original<typeof import('@/lib/feature-flags/server')>()),
  featureOn: async () => true,
}))
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: () => undefined,
    getAll: () => [],
    set: () => undefined,
    delete: () => undefined,
    has: () => false,
  }),
  headers: async () => new Headers(),
}))
vi.mock('next/server', async original => ({
  ...(await original<typeof import('next/server')>()),
  after: () => undefined,
}))
vi.mock('@vercel/blob', () => {
  const touch = (name: string) => async () => {
    h.writes.push(`blob ${name}`)
    return { pathname: 'x', url: 'https://x/x', blobs: [], hasMore: false }
  }
  return {
    put: touch('put'),
    del: touch('del'),
    copy: touch('copy'),
    list: touch('list'),
    get: touch('get'),
    head: touch('head'),
  }
})

const FIELDS: Row = Object.fromEntries([
  ...[
    'companyId',
    'company_id',
    'company',
    'officeId',
    'office_id',
    'office',
    'officeCompanyId',
    'clientCompanyId',
    'client_id',
    'clientId',
    'targetCompanyId',
    'fromCompanyId',
    'toCompanyId',
  ].map(k => [k, A]),
  ...[
    'id',
    'documentId',
    'document_id',
    'invoiceId',
    'invoice_id',
    'employeeId',
    'employee_id',
    'projectId',
    'project_id',
    'threadId',
    'thread_id',
    'workerId',
    'worker_id',
    'vehicleId',
    'vehicle_id',
    'policyId',
    'payrollListId',
    'payroll_list_id',
    'listId',
    'groupId',
    'group_id',
    'accountId',
    'account_id',
    'transactionId',
    'transaction_id',
    'tx_id',
    'txId',
    'protocolId',
    'protocol_id',
    'itemId',
    'item_id',
    'targetId',
    'target_id',
    'contractId',
    'contract_id',
    'stampId',
    'offerId',
    'offer_id',
    'customer_id',
    'tool_id',
    'case_id',
    'memberId',
  ].map(k => [k, REC]),
  ...[
    'ids',
    'invoiceIds',
    'invoice_ids',
    'documentIds',
    'document_ids',
    'transactionIds',
    'employeeIds',
    'employee_ids',
    'items',
  ].map(k => [k, [REC]]),
  ...Object.entries({
    name: 'Test',
    title: 'Test',
    text: 'Test',
    body: 'Test',
    message: 'Test',
    note: 'Test',
    reason: 'Test',
    email: 'a@example.test',
    date: '2026-12-01',
    from: '2026-12-01',
    to: '2026-12-31',
    year: 2026,
    month: '2026-12',
    amount: 10,
    role: 'viewer',
    nip: '5260250274',
    status: 'active',
    type: 'test',
    kind: 'test',
    action: 'save',
  }),
])
/** Trasy, które najpierw sprawdzają treść żądania: pola potrzebne, żeby doszły do kontroli dostępu. */
const EXTRA: Record<string, Row> = {
  'POST approvals/[type]/[id]': { type: 'sale', action: 'approve' },
  'PATCH braki': { status: 'open' },
  'POST comments': { type: 'document' },
  'POST documents/status': { status: 'approved', items: [{ kind: 'document', id: REC }] },
  'PATCH hr/contracts/register/[id]': { action: 'sign' },
  'POST hr/contracts/register': { action: 'next', employment_kind: 'fixed' },
  'PATCH hr/contracts/signature': { status: 'signed' },
  'POST hr/contracts/templates': { kind: 'civil_law' },
  'POST hr/contracts': {
    contract_number: '1/2026',
    employment_kind: 'fixed',
    contract_date: '2026-12-01',
    start_date: '2026-12-01',
    end_date: null,
    position: 'Test',
    work_time: '1/1',
    salary_type: 'monthly',
    salary_gross: 5000,
  },
  'POST hr/payroll-recon': { action: 'deleteImport' },
  'POST hr/timesheets/groups': { leader_user_ids: ['x'], worker_ids: [REC] },
  'POST hr/timesheets/lists/[id]': { action: 'accept' },
  'PUT hr/timesheets/lists': { period: '2026-12', rows: [] },
  'POST invoicing/attachments': { source: 'app' },
  // Miesiąc z przyszłości: trasa sprawdza dostęp, a potem odmawia przez miesiąc (400), niezależnie od dzisiejszej daty
  'POST invoicing/bank/statements/remind': { month: '2100-01' },
  'POST invoicing/deductions': { source: 'app' },
  'DELETE invoicing/deductions': { source: 'app' },
  'POST invoicing/payments/mark': { source: 'app' },
  'POST invoicing/payments': { source: 'app' },
  'POST invoicing/retention': { source: 'app' },
  'POST ksef/inbox/[id]/ask-client': { question: 'Test' },
  'POST ksef/inbox/[id]/client-answer': { known: true, answer: 'Test test test' },
  'POST ksef/inbox/[id]/not-mine': { action: 'report', reason: 'unknown' },
  'POST projects/invoice-split': { service_id: REC, shares: [{ project_id: REC, net: 10 }] },
  'POST projects/[id]/parts': { shares: [{ project_id: REC, net: 10 }] },
  'POST ksef/invoices/import': { selectedInvoices: ['x'] },
  'PATCH notifications': { notification_ids: [REC] },
  'POST whatsapp/mark-read': { messageId: REC },
  'POST whatsapp/messages/review': { messageId: REC },
  'PUT whatsapp/messages/review': { messageIds: [REC] },
  'POST poczta/szablony': { shared: true },
  'PUT team/mailboxes': { userId: 'accountantA', mailboxes: [] },
  'POST demo/add': { kind: 'biuro' },
  'POST analiza-plikow/plan': {
    instruction: 'Test',
    tables: [{ id: 't1', name: 'a', rowCount: 0, columns: [], sample: [] }],
  },
  'POST si-msk/cofnij': { op: 'anomaly', arg: 'x' },
  'DELETE invoicing/bank/transactions/[id]/duplicate': { twin: '00000000-0000-4000-8000-0000000000c2' },
  'POST hr/contracts/generate': {
    action: 'save',
    kind: 'civil_law',
    number: '1/2026',
    contract_date: '2026-12-01',
    place: 'Warszawa',
    start: '2026-12-01',
  },
}

type Route = { method: string; route: string }
const label = (r: Route) => `${r.method} ${r.route}`
const routes: Route[] = routeManifest().filter(r => r.mutation && r.identity === 'członek firmy')

type Handler = (req: NextRequest, ctx: { params: Promise<Row> }) => Promise<Response>
async function call(r: Route, form: boolean): Promise<number> {
  const fields = { ...FIELDS, ...EXTRA[label(r)] }
  const mod = (await import(/* @vite-ignore */ path.resolve('app/api', r.route, 'route.ts'))) as Record<string, Handler>
  const params = Object.fromEntries(
    [...r.route.matchAll(/\[(?:\.\.\.)?(\w+)\]/g)].map(m => [
      m[1],
      /^company/i.test(m[1]) || /^(companies|company)\/\[id\]/.test(r.route) ? A : m[1] === 'type' ? 'sale' : REC,
    ]),
  )
  const query = new URLSearchParams(
    Object.entries(fields)
      .filter(([, v]) => !Array.isArray(v))
      .map(([k, v]) => [k, String(v)]),
  )
  const url = `https://pl.misk.work/api/${r.route.replace(/\[(?:\.\.\.)?(\w+)\]/g, (_, k) => String(params[k]))}?${query}`
  let body: BodyInit = JSON.stringify({ ...fields, ...(/^(companies|company)\b/.test(r.route) ? { id: A } : {}) })
  if (form) {
    const f = new FormData()
    for (const [k, v] of Object.entries(fields)) f.set(k, Array.isArray(v) ? JSON.stringify(v) : String(v))
    f.set('file', new File([new Uint8Array([37, 80, 68, 70])], 'a.pdf', { type: 'application/pdf' }))
    body = f
  }
  const headers: HeadersInit = form ? {} : { 'content-type': 'application/json' }
  try {
    const res = await mod[r.method](new NextRequest(url, { method: r.method, body, headers }), {
      params: Promise.resolve(params),
    })
    return res.status
  } catch {
    return 599 // wyjątek w środku trasy: kontrola dostępu już minęła
  }
}

const REFUSED = [401, 403, 404]
/** Wywołanie jako dana osoba; gdy trasa odrzuci JSON (np. czeka na plik), drugi raz jako formularz. */
async function attempt(r: Route, user: { id: string; role: string }) {
  h.user = { ...user, name: user.id, email: `${user.id}@example.test` }
  h.writes = []
  h.network = []
  let status = await call(r, false)
  if (!REFUSED.includes(status) && !h.writes.length) {
    const second = await call(r, true)
    if (REFUSED.includes(second)) status = second
  }
  return { status, writes: h.writes, network: h.network }
}

/** Trasy, które działają na własnych danych osoby: odpowiedź inna niż odmowa jest poprawna, ale bez zapisu w firmie A. */
const OWN_DATA: Record<string, string> = {
  'DELETE kalendarz-google': 'odłącza własny kalendarz osoby, bez parametru firmy',
  'POST poczta/ai-draft': 'nic nie zapisuje; firma służy tylko do rozliczenia kosztu i jest sprawdzana',
}

/**
 * Trasy, na których test nic nie rozstrzyga: w tej bazie odmowę dostaje też osoba z firmy A (np. wyłączona funkcja,
 * tylko demo, rekord o szczególnym kształcie). Listę wolno tylko skracać.
 */
const INCONCLUSIVE = new Set([
  'DELETE comments/[id]',
  'POST company',
  'POST demo/add',
  'POST demo/personalize',
  'POST demo/reset',
  'POST documents/email-inbox/message',
  'POST documents/email-inbox/reply',
  'DELETE documents/whatsapp/[id]',
  'POST historia-pojazdow/entries',
  'POST hr/contracts/register',
  'DELETE hr/postings/[id]/files',
  'POST invoicing/bank/statements',
  'POST invoicing/costing/draft',
  'POST invoicing/costing/labor',
  'PATCH invoicing/costing/materials/[id]',
  'DELETE invoicing/costing/materials/[id]',
  'POST invoicing/costing/materials/from-invoices',
  'POST invoicing/costing/materials',
  'POST invoicing/costing/new-item',
  'PUT invoicing/costing',
  'PUT invoicing/recurring/service',
  'POST messages/attachments/[id]/sign',
  'PATCH messages/threads/[id]/case',
  'PUT office/aml/card',
  'POST poczta/misk-inbox/send',
  'PUT projects/[id]/contracts/[contractId]',
  'DELETE projects/[id]/contracts/[contractId]',
  'PUT projects/[id]/expenses/[expenseId]',
  'DELETE projects/[id]/expenses/[expenseId]',
  'POST si-msk/feedback',
  'POST si-msk/potwierdz',
  'POST stamps/apply',
  'POST tax-obligations/import',
  'DELETE team/accountant-share',
  'PUT team/members/[id]/phone',
  'PATCH team/members/[id]',
  'DELETE team/members/[id]',
  'POST team/members/[id]/share',
  'POST user-accountants',
  'POST whatsapp/mark-read',
])

beforeEach(() => {
  vi.stubGlobal('fetch', async (u: unknown) => {
    h.network.push(String(u))
    throw new Error('sieć wyłączona w teście')
  })
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})

describe('zapisy firmy A: osoba z firmy B wobec osoby z firmy A', () => {
  it('spis tras nie jest pusty', () => {
    expect(routes.length).toBeGreaterThan(500)
  })

  it('właściciel firmy B: każda trasa odmawia i nic nie zapisuje', async () => {
    const leaks: string[] = []
    for (const r of routes) {
      const { status, writes, network } = await attempt(r, { id: 'ownerB', role: 'client' })
      const ok = REFUSED.includes(status) || label(r) in OWN_DATA
      if (!ok || writes.length || network.length)
        leaks.push(`${label(r)}: ${status} ${[...writes, ...network].join(', ')}`)
    }
    expect(leaks).toEqual([])
  }, 240_000)

  it.skipIf(IS_UA)(
    'kontrola: tę samą prośbę osoby z firmy A trasa przepuszcza dalej (odmowa dla B wynika z firmy)',
    async () => {
      const stuck: string[] = []
      for (const r of routes) {
        if (label(r) in OWN_DATA) continue
        let passed = false
        for (const user of [
          { id: 'ownerA', role: 'client' },
          { id: 'accountantA', role: 'accountant' },
        ]) {
          const { status, writes } = await attempt(r, user)
          passed = !REFUSED.includes(status) || writes.length > 0
          if (passed) break
        }
        if (!passed) stuck.push(label(r))
      }
      expect(stuck.filter(k => !INCONCLUSIVE.has(k))).toEqual([])
      // Trasa, która zaczęła być rozstrzygana, schodzi z listy
      expect([...INCONCLUSIVE].filter(k => !stuck.includes(k))).toEqual([])
    },
    240_000,
  )
})
