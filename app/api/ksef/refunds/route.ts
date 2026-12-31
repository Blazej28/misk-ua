import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess, jsonError } from '@/lib/auth/company-access'
import { companyAccounts } from '@/lib/bank/own-accounts'
import {
  PERSON_KEY_RE,
  payeeKeyOf,
  type RefundGroup,
  type RefundPayee,
  type RefundPerson,
} from '@/lib/invoicing/refunds-core'
import { round2 } from '@/lib/utils'
import { isTeamAdminRole } from '@/lib/team'
import { tripRefundPurchaseIds } from '@/lib/hr/trips/store'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { isForeignCurrency, plnOf } from '@/lib/ksef/fx-display'
import { allRows } from '@/lib/supabase/fetch-all'
import { todayInCountry } from '@/lib/today'

/**
 * Zwroty wydatków pracownikom (Faktury → Zakupy → „Do zwrotu (karta)”).
 *
 * GET  ?companyId&people=1             → { people } (lista „Komu zwrócić”)
 * GET  ?companyId&month=YYYY-MM|all    → { people, groups, ownAccounts, company } — zestawienie na osobę
 *        all = wszystkie niezwrócone; miesiąc = dokumenty z tego miesiąca (także już zwrócone)
 * PUT  { companyId, key, name, bank_account, email, phone } → zapis danych do przelewu zwrotu
 * POST { companyId, ids, refund_status: 'refunded'|'to_refund' } → „Zwrócono” / „Cofnij” dla wielu dokumentów
 * POST { companyId, action: 'add_person', name } → „+ Dodaj pracownika” z listy „Komu zwrócić” → { person }
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any

const foldName = (s: string) => s.toLocaleLowerCase('pl').replace(/\s+/g, ' ').trim()

async function loadPeople(supabase: Db, companyId: string): Promise<RefundPerson[]> {
  // company_users ma dwa klucze do users (user_id i shared_by) – bez wskazania klucza zapytanie zwracało błąd i pustą listę
  const [members, employees, workers, extra] = await Promise.all([
    supabase
      .from('company_users')
      .select('user_id, users!company_users_user_id_fkey(id, name, email, phone)')
      .eq('company_id', companyId)
      .limit(500),
    allRows(
      supabase.from('employees').select('id, first_name, last_name, status, email, phone').eq('company_id', companyId),
    ),
    allRows(
      supabase
        .from('attendance_workers')
        .select('id, first_name, last_name, active, phone')
        .eq('company_id', companyId),
    ),
    supabase
      .from('expense_refund_payees')
      .select('person_key, name, email, phone')
      .eq('company_id', companyId)
      .like('person_key', 'p:%')
      .limit(500),
  ])
  for (const r of [members, employees, workers, extra])
    if (r.error) console.error('[refunds] lista osób:', r.error.message)
  const out: RefundPerson[] = []
  const seen = new Set<string>()
  const hrNames = new Set<string>()
  for (const m of (members.data ?? []) as {
    user_id: string
    users: { id: string; name: string | null; email: string | null; phone: string | null } | null
  }[]) {
    const key = `u:${m.user_id}`
    if (seen.has(key) || !PERSON_KEY_RE.test(key)) continue
    seen.add(key)
    out.push({
      key,
      name: m.users?.name || m.users?.email || 'Osoba z zespołu',
      source: 'team',
      email: m.users?.email ?? null,
      phone: m.users?.phone ?? null,
    })
  }
  for (const e of (employees.data ?? []) as {
    id: string
    first_name: string | null
    last_name: string | null
    status: string | null
    email: string | null
    phone: string | null
  }[]) {
    if (e.status === 'terminated') continue
    const name = `${e.first_name ?? ''} ${e.last_name ?? ''}`.trim()
    if (!name) continue
    hrNames.add(foldName(name))
    out.push({ key: `e:${e.id}`, name, source: 'hr', email: e.email, phone: e.phone })
  }
  // Kartoteka Kadr (listy obecności) – ta sama osoba bywa też w employees, wtedy pokazujemy ją raz
  for (const w of (workers.data ?? []) as {
    id: string
    first_name: string | null
    last_name: string | null
    active: boolean | null
    phone: string | null
  }[]) {
    if (w.active === false) continue
    const name = `${w.first_name ?? ''} ${w.last_name ?? ''}`.trim()
    if (!name || hrNames.has(foldName(name))) continue
    hrNames.add(foldName(name))
    out.push({ key: `w:${w.id}`, name, source: 'hr', email: null, phone: w.phone })
  }
  for (const p of (extra.data ?? []) as {
    person_key: string
    name: string
    email: string | null
    phone: string | null
  }[]) {
    if (!PERSON_KEY_RE.test(p.person_key)) continue
    out.push({ key: p.person_key, name: p.name, source: 'other', email: p.email, phone: p.phone })
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, 'pl'))
}

/**
 * „+ Dodaj pracownika” z listy „Komu zwrócić”: z dostępem do Kadr osoba trafia do kartoteki Kadr
 * (attendance_workers), bez niego – tylko na listę zwrotów (expense_refund_payees, klucz p:).
 */
async function addPerson(companyId: string, userId: string, rawName: unknown) {
  const name = typeof rawName === 'string' ? rawName.trim().replace(/\s+/g, ' ').slice(0, 140) : ''
  const parts = name.split(' ')
  if (parts.length < 2) return jsonError(400, 'Wpisz imię i nazwisko')
  const supabase = createServiceRoleClient()
  const people = await loadPeople(supabase, companyId)
  const same = people.find(p => foldName(p.name) === foldName(name))
  if (same) return NextResponse.json({ person: same, existing: true })

  const hr = await requireCompanyAccess(companyId, { permission: 'hr', module: 'hr' })
  if (!hr.error) {
    const first = parts.slice(0, -1).join(' ')
    const last = parts[parts.length - 1]
    const { data, error } = await supabase
      .from('attendance_workers')
      .insert({ company_id: companyId, first_name: first, last_name: last, created_by: userId })
      .select('id, first_name, last_name, phone')
      .single()
    if (error || !data) return jsonError(500, 'Nie udało się dodać pracownika')
    const person: RefundPerson = {
      key: `w:${data.id}`,
      name: `${data.first_name} ${data.last_name}`.trim(),
      source: 'hr',
      email: null,
      phone: data.phone ?? null,
    }
    return NextResponse.json({ person })
  }
  const key = `p:${crypto.randomUUID()}`
  const { error } = await supabase
    .from('expense_refund_payees')
    .insert({ company_id: companyId, person_key: key, name, updated_by: userId, updated_at: new Date().toISOString() })
  if (error) return jsonError(500, 'Nie udało się dodać osoby')
  const person: RefundPerson = { key, name, source: 'other', email: null, phone: null }
  return NextResponse.json({ person })
}

export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('companyId')
  const g = await requireCompanyAccess(companyId, { permission: 'documents' })
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const people = await loadPeople(supabase, companyId!)
  if (sp.get('people') === '1') return NextResponse.json({ people })

  const month = sp.get('month') || 'all'
  if (month !== 'all' && !/^\d{4}-\d{2}$/.test(month)) return jsonError(400, 'Zły miesiąc')
  let q = supabase
    .from('ksef_imported_invoices')
    .select(
      'id, invoice_number, issue_date, seller_name, gross_amount, gross_pln, exchange_rate, currency, refund_status, refund_to, refunded_at, submitted_by',
    )
    .eq('company_id', companyId!)
    .eq('subject_type', 'Subject2')
    .not('review_status', 'in', '(hidden,rejected)')
    .order('issue_date', { ascending: true })
  if (month === 'all') q = q.in('refund_status', ['to_refund', 'no_statement'])
  else {
    const [y, m] = month.split('-').map(Number)
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
    q = q
      .in('refund_status', ['to_refund', 'no_statement', 'refunded'])
      .gte('issue_date', `${month}-01`)
      .lte('issue_date', `${month}-${String(last).padStart(2, '0')}`)
  }
  const [{ data: rows, error }, { data: payees }, { data: company }, own, inTrips] = await Promise.all([
    allRows(q),
    supabase
      .from('expense_refund_payees')
      .select('person_key, name, bank_account, email, phone')
      .eq('company_id', companyId!),
    supabase.from('companies').select('name, address, city, postal_code').eq('id', companyId!).maybeSingle(),
    companyAccounts(supabase, companyId!).catch(() => []),
    // квитки й готелі, які відшкодовуються у звіті про відрядження (Kadry → Відрядження) – тут не показуємо, щоб не відшкодувати двічі
    tripRefundPurchaseIds(supabase, companyId!),
  ])
  if (error) return jsonError(safeErrorStatus(error.message), safeErrorText(error.message))

  // Numer prywatnego konta pracownika: właściciel, administrator, Rachunki bankowe, Kadry i sama ta osoba (audyt P3-03)
  const seesAccounts =
    g.access.isSuperAdmin ||
    isTeamAdminRole(g.access.role) ||
    g.access.permissions.includes('bank') ||
    g.access.permissions.includes('hr')
  const names = new Map(people.map(p => [p.key, p.name]))
  const payeeMap = new Map<string, RefundPayee>(
    ((payees ?? []) as (RefundPayee & { person_key: string })[]).map(p => [
      p.person_key,
      seesAccounts || p.person_key === `u:${g.access.user.id}` || !p.bank_account
        ? { name: p.name, bank_account: p.bank_account, email: p.email, phone: p.phone }
        : { name: p.name, bank_account: null, email: p.email, phone: p.phone, account_hidden: true },
    ]),
  )
  // Osoby spoza obecnego zespołu (np. ktoś już odszedł) — nazwa z kont
  const missingUsers = [
    ...new Set(
      ((rows ?? []) as { refund_to: string | null; submitted_by: string | null }[])
        .map(r => payeeKeyOf(r))
        .filter((k): k is string => !!k && k.startsWith('u:') && !names.has(k) && !payeeMap.has(k))
        .map(k => k.slice(2)),
    ),
  ]
  if (missingUsers.length) {
    const { data: us } = await supabase.from('users').select('id, name, email').in('id', missingUsers)
    for (const u of (us ?? []) as { id: string; name: string | null; email: string | null }[])
      names.set(`u:${u.id}`, u.name || u.email || 'Osoba')
  }

  const groups = new Map<string, RefundGroup>()
  for (const r of (rows ?? []) as {
    id: string
    invoice_number: string
    issue_date: string | null
    seller_name: string | null
    gross_amount: number | string | null
    gross_pln: number | string | null
    exchange_rate: number | string | null
    currency: string | null
    refund_status: string
    refund_to: string | null
    refunded_at: string | null
    submitted_by: string | null
  }[]) {
    if (inTrips.has(r.id) && r.refund_status !== 'refunded') continue
    const key = payeeKeyOf(r)
    const gk = key ?? '-'
    let grp = groups.get(gk)
    if (!grp) {
      const payee = key ? (payeeMap.get(key) ?? null) : null
      grp = {
        key,
        name: (key && (payee?.name || names.get(key))) || (key ? 'Osoba' : 'Nie wiadomo komu'),
        payee,
        due: 0,
        pending: 0,
        refunded: 0,
        invoices: [],
      }
      groups.set(gk, grp)
    }
    // Zwrot idzie przelewem w złotych: faktura w USD / EUR po kursie NBP z faktury
    const foreign = isForeignCurrency(r)
    const gross = foreign ? (plnOf(r) ?? Number(r.gross_amount ?? 0)) : Number(r.gross_amount ?? 0)
    if (r.refund_status === 'to_refund') grp.due = round2(grp.due + gross)
    else if (r.refund_status === 'no_statement') grp.pending = round2(grp.pending + gross)
    else if (r.refund_status === 'refunded') grp.refunded = round2(grp.refunded + gross)
    grp.invoices.push({
      id: r.id,
      invoice_number: r.invoice_number,
      issue_date: r.issue_date,
      seller_name: r.seller_name,
      gross_amount: gross,
      currency: r.currency,
      orig_amount: foreign ? Number(r.gross_amount ?? 0) : null,
      refund_status: r.refund_status,
      refunded_at: r.refunded_at,
      chosen: !!r.refund_to,
    })
  }
  const list = [...groups.values()].sort((a, b) =>
    a.key === null ? 1 : b.key === null ? -1 : b.due + b.pending - (a.due + a.pending),
  )

  return NextResponse.json({
    people,
    groups: list,
    company: company
      ? {
          name: company.name,
          address: [company.address, [company.postal_code, company.city].filter(Boolean).join(' ')]
            .filter(Boolean)
            .join(', '),
        }
      : null,
    ownAccounts: (
      own as { account_number: string; name: string | null; is_default: boolean; status?: string; kind?: string }[]
    )
      .filter(a => a.status !== 'rejected' && a.kind !== 'vat')
      .map(a => ({ number: a.account_number, name: a.name, isDefault: a.is_default })),
  })
}

const clip = (v: unknown, n: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : null)

export async function PUT(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const g = await requireCompanyAccess(body.companyId, { permission: 'documents', write: true })
  if (g.error) return g.error
  if (typeof body.key !== 'string' || !PERSON_KEY_RE.test(body.key)) return jsonError(400, 'Wybierz osobę')
  // Dane do zwrotu (numer konta) innej osoby zmienia tylko właściciel/administrator; każdy może swoje (A-M6, przegląd 15.12)
  const self = body.key === `u:${g.access.user.id}`
  if (!self && !g.access.isSuperAdmin && !isTeamAdminRole(g.access.role))
    return jsonError(403, 'Dane do zwrotu innej osoby zmienia właściciel albo administrator firmy')
  if (body.key.startsWith('u:') && !self) {
    const { data: member } = await createServiceRoleClient()
      .from('company_users')
      .select('user_id')
      .eq('company_id', body.companyId)
      .eq('user_id', body.key.slice(2))
      .limit(1)
    if (!member?.length) return jsonError(404, 'Tej osoby nie ma w firmie')
  }
  const name = clip(body.name, 140)
  if (!name) return jsonError(400, 'Podaj imię i nazwisko odbiorcy')
  const account =
    clip(body.bank_account, 60)
      ?.replace(/[^\dA-Za-z]/g, '')
      .toUpperCase() ?? null
  if (account && !/^(PL)?\d{26}$/.test(account)) return jsonError(400, 'Numer konta musi mieć 26 cyfr')
  const row = {
    company_id: body.companyId,
    person_key: body.key,
    name,
    bank_account: account ? account.replace(/^PL/, '') : null,
    email: clip(body.email, 200),
    phone: clip(body.phone, 40),
    updated_by: g.access.user.id,
    updated_at: new Date().toISOString(),
  }
  const { error } = await createServiceRoleClient()
    .from('expense_refund_payees')
    .upsert(row, { onConflict: 'company_id,person_key' })
  if (error) return jsonError(500, error.message)
  return NextResponse.json({
    payee: { name: row.name, bank_account: row.bank_account, email: row.email, phone: row.phone },
  })
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const g = await requireCompanyAccess(body.companyId, { permission: 'documents', write: true })
  if (g.error) return g.error
  if (body.action === 'add_person') return addPerson(body.companyId, g.access.user.id, body.name)
  const ids = Array.isArray(body.ids)
    ? body.ids.filter((x: unknown) => typeof x === 'string' && /^[0-9a-f-]{36}$/i.test(x)).slice(0, 1000)
    : []
  if (!ids.length) return jsonError(400, 'Zaznacz dokumenty')
  const status = body.refund_status
  if (status !== 'refunded' && status !== 'to_refund') return jsonError(400, 'Zły status zwrotu')
  const supabase = createServiceRoleClient()
  const today = todayInCountry()
  const { data, error } = await supabase
    .from('ksef_imported_invoices')
    .update(
      status === 'refunded'
        ? { refund_status: 'refunded', refunded_at: today, updated_at: new Date().toISOString() }
        : { refund_status: 'to_refund', refunded_at: null, updated_at: new Date().toISOString() },
    )
    .eq('company_id', body.companyId)
    .in('id', ids)
    .in('refund_status', status === 'refunded' ? ['to_refund', 'no_statement'] : ['refunded'])
    .select('id')
  if (error) return jsonError(safeErrorStatus(error.message), safeErrorText(error.message))
  return NextResponse.json({ updated: (data ?? []).length })
}
