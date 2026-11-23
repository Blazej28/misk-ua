import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { isAccountantFor } from '@/lib/tax/access'
import { isMissingTable } from '@/lib/db-missing'
import { DEFAULT_CHART, synthetic } from '@/lib/gl/chart'
import { proposeEntries, validateEntry, type GlEntryInput } from '@/lib/gl/auto'
import { loadAccounts, loadLines, statements, turnover } from '@/lib/gl/ledger'

export const maxDuration = 60
export const dynamic = 'force-dynamic'

const MISSING_SQL = 'Najpierw uruchom skrypt SQL 044-pelna-ksiegowosc.sql w Supabase.'
const isDate = (v: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(String(v ?? ''))

/**
 * GET /api/ksiegowosc?company_id&year&view=journal|accounts|turnover|ledger|statements[&month][&account][&buffer=1]
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const year = Number(sp.get('year') ?? new Date().getFullYear())
  const view = sp.get('view') ?? 'journal'
  const month = Number(sp.get('month') ?? 0)
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const { accounts, ready } = await loadAccounts(companyId!)
  const base = { ready, canEdit: isAccountantFor(g.access), year }
  if (!ready) return NextResponse.json({ ...base, accounts: [] })
  const from = month ? `${year}-${String(month).padStart(2, '0')}-01` : `${year}-01-01`
  const to = month ? new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10) : `${year}-12-31`
  try {
    switch (view) {
      case 'accounts':
        return NextResponse.json({ ...base, accounts })
      case 'journal': {
        let q = supabase
          .from('gl_entries')
          .select('*, gl_lines(*)')
          .eq('company_id', companyId!)
          .eq('year', year)
          .gte('booking_date', from)
          .lte('booking_date', to)
          .order('booking_date')
          .order('entry_no', { nullsFirst: false })
          .limit(2000)
        const status = sp.get('status')
        if (status === 'buffer' || status === 'posted') q = q.eq('status', status)
        const { data, error } = await q
        if (error) throw new Error(error.message)
        const { data: fy } = await supabase.from('gl_fiscal_years').select('*').eq('company_id', companyId!).eq('year', year).maybeSingle()
        return NextResponse.json({ ...base, accounts, entries: data ?? [], fiscalYear: fy })
      }
      case 'turnover': {
        const lines = await loadLines(companyId!, year, { includeBuffer: sp.get('buffer') === '1', to })
        return NextResponse.json({ ...base, accounts, rows: turnover(lines, accounts, from, to, sp.get('level') === 'analytic' ? 'analytic' : 'synthetic') })
      }
      case 'ledger': {
        const account = sp.get('account') ?? ''
        const lines = await loadLines(companyId!, year, { includeBuffer: sp.get('buffer') === '1', account, to })
        return NextResponse.json({ ...base, accounts, lines })
      }
      case 'statements': {
        const lines = await loadLines(companyId!, year, { includeBuffer: sp.get('buffer') === '1', to })
        return NextResponse.json({ ...base, accounts, statements: statements(lines, accounts, to), to })
      }
      default:
        return NextResponse.json({ error: 'Nieznany widok' }, { status: 400 })
    }
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}

async function ensureYearOpen(companyId: string, year: number) {
  const supabase = createServiceRoleClient()
  const { data } = await supabase.from('gl_fiscal_years').select('status').eq('company_id', companyId).eq('year', year).maybeSingle()
  if (data?.status === 'closed') return `Rok ${year} jest zamknięty`
  if (!data) await supabase.from('gl_fiscal_years').insert({ company_id: companyId, year, start_date: `${year}-01-01`, end_date: `${year}-12-31` })
  return null
}

async function insertEntry(companyId: string, e: GlEntryInput, userId: string) {
  const supabase = createServiceRoleClient()
  const year = Number(e.booking_date.slice(0, 4))
  const { data, error } = await supabase
    .from('gl_entries')
    .insert({
      company_id: companyId,
      year,
      journal: e.journal,
      doc_number: e.doc_number.slice(0, 200),
      doc_date: e.doc_date,
      operation_date: e.operation_date || null,
      booking_date: e.booking_date,
      description: e.description.slice(0, 500),
      counterparty_nip: e.counterparty_nip || null,
      counterparty_name: e.counterparty_name || null,
      source_key: e.source_key || null,
      status: 'buffer',
      created_by: userId,
    })
    .select('id')
    .single()
  if (error) return { error }
  const { error: le } = await supabase.from('gl_lines').insert(
    e.lines.map(l => ({
      company_id: companyId,
      entry_id: data.id,
      account_number: l.account_number,
      side: l.side,
      amount: Math.round(l.amount * 100) / 100,
      description: l.description || null,
      counterparty_nip: l.counterparty_nip || null,
      counterparty_name: l.counterparty_name || null,
      settlement_doc: l.settlement_doc || null,
      due_date: l.due_date || null,
    })),
  )
  if (le) {
    await supabase.from('gl_entries').delete().eq('id', data.id)
    return { error: le }
  }
  return { id: data.id as string }
}

/**
 * POST { company_id, action, ... }
 *  init_chart — wzorcowy plan kont, add_account, delete_account,
 *  generate { month } — propozycje dekretów z dokumentów do bufora,
 *  save_entry { entry } — dowód ręczny (PK) do bufora, delete_entry { id } — tylko z bufora,
 *  post { ids? | month } — księgowanie z bufora z numeracją dziennika,
 *  close_year / reopen_year { year }
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const companyId: string | undefined = body.company_id
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  if (g.error) return g.error
  if (!isAccountantFor(g.access)) return NextResponse.json({ error: 'Księgi prowadzi księgowa' }, { status: 403 })
  const supabase = createServiceRoleClient()
  const userId = g.access.user.id
  const fail = (err: { code?: string; message?: string } | null) =>
    NextResponse.json({ error: isMissingTable(err) ? MISSING_SQL : err?.message || 'Nie udało się' }, { status: isMissingTable(err) ? 409 : 500 })

  switch (body.action) {
    case 'init_chart': {
      const rows = DEFAULT_CHART.map(a => ({
        company_id: companyId,
        number: a.number,
        name: a.name,
        type: a.type,
        bs_position: a.bs ?? null,
        bs_position_credit: a.bsCredit ?? null,
        pl_position: a.pl ?? null,
        settlement: !!a.settlement,
      }))
      const { error } = await supabase.from('gl_accounts').upsert(rows, { onConflict: 'company_id,number', ignoreDuplicates: true })
      if (error) return fail(error)
      return NextResponse.json({ ok: true, added: rows.length })
    }
    case 'add_account': {
      const number = String(body.number ?? '').trim()
      const name = String(body.name ?? '').trim()
      if (!/^[0-9][0-9A-Za-z.-]*$/.test(number) || !name) return NextResponse.json({ error: 'Podaj numer (np. 402-1) i nazwę konta' }, { status: 400 })
      const { accounts } = await loadAccounts(companyId!)
      const parent = accounts.find(a => a.number === synthetic(number))
      const { error } = await supabase.from('gl_accounts').insert({
        company_id: companyId,
        number,
        name: name.slice(0, 200),
        type: body.type || parent?.type || 'aktywno-pasywne',
        bs_position: body.bs_position ?? parent?.bs_position ?? null,
        bs_position_credit: body.bs_position_credit ?? parent?.bs_position_credit ?? null,
        pl_position: body.pl_position ?? parent?.pl_position ?? null,
        settlement: body.settlement ?? parent?.settlement ?? false,
      })
      if (error) return fail(error)
      return NextResponse.json({ ok: true })
    }
    case 'delete_account': {
      const number = String(body.number ?? '')
      const { count } = await supabase.from('gl_lines').select('id', { count: 'exact', head: true }).eq('company_id', companyId!).eq('account_number', number)
      if (count) return NextResponse.json({ error: 'Konto ma zapisy, nie można go usunąć (możesz je wyłączyć)' }, { status: 400 })
      const { error } = await supabase.from('gl_accounts').delete().eq('company_id', companyId!).eq('number', number)
      if (error) return fail(error)
      return NextResponse.json({ ok: true })
    }
    case 'generate': {
      const month = String(body.month ?? '')
      if (!/^\d{4}-\d{2}$/.test(month)) return NextResponse.json({ error: 'Podaj miesiąc' }, { status: 400 })
      const closed = await ensureYearOpen(companyId!, Number(month.slice(0, 4)))
      if (closed) return NextResponse.json({ error: closed }, { status: 400 })
      const proposals = await proposeEntries(companyId!, month)
      const { data: existing, error } = await supabase.from('gl_entries').select('source_key').eq('company_id', companyId!).not('source_key', 'is', null)
      if (error) return fail(error)
      const have = new Set((existing ?? []).map(e => e.source_key))
      let added = 0
      for (const p of proposals) {
        if (p.source_key && have.has(p.source_key)) continue
        const r = await insertEntry(companyId!, p, userId)
        if ('error' in r && r.error) return fail(r.error)
        added++
      }
      return NextResponse.json({ ok: true, added, skipped: proposals.length - added })
    }
    case 'save_entry': {
      const e = body.entry as GlEntryInput
      if (!e || !isDate(e.booking_date) || !isDate(e.doc_date)) return NextResponse.json({ error: 'Podaj daty dowodu i księgowania' }, { status: 400 })
      if (!String(e.doc_number ?? '').trim() || !String(e.description ?? '').trim()) return NextResponse.json({ error: 'Podaj numer i opis dowodu' }, { status: 400 })
      e.lines = (e.lines ?? []).map(l => ({ ...l, amount: Number(String(l.amount).replace(',', '.')) || 0, account_number: String(l.account_number ?? '').trim() }))
      const err = validateEntry(e)
      if (err) return NextResponse.json({ error: err }, { status: 400 })
      const { accounts } = await loadAccounts(companyId!)
      const known = new Set(accounts.map(a => a.number))
      const unknown = e.lines.map(l => l.account_number).filter(n => !known.has(n) && !known.has(synthetic(n)))
      if (unknown.length) return NextResponse.json({ error: `Brak kont w planie kont: ${[...new Set(unknown)].join(', ')}` }, { status: 400 })
      const closed = await ensureYearOpen(companyId!, Number(e.booking_date.slice(0, 4)))
      if (closed) return NextResponse.json({ error: closed }, { status: 400 })
      if (body.id) {
        const { data: old } = await supabase.from('gl_entries').select('status').eq('id', String(body.id)).eq('company_id', companyId!).maybeSingle()
        if (old?.status !== 'buffer') return NextResponse.json({ error: 'Zaksięgowanego dowodu nie można zmienić. Zrób storno albo korektę PK.' }, { status: 400 })
        await supabase.from('gl_entries').delete().eq('id', String(body.id)).eq('company_id', companyId!)
      }
      const r = await insertEntry(companyId!, { ...e, journal: e.journal || 'PK', source_key: null }, userId)
      if ('error' in r && r.error) return fail(r.error)
      return NextResponse.json({ ok: true, id: r.id })
    }
    case 'delete_entry': {
      const { data: old } = await supabase.from('gl_entries').select('status').eq('id', String(body.id ?? '')).eq('company_id', companyId!).maybeSingle()
      if (!old) return NextResponse.json({ error: 'Nie znaleziono dowodu' }, { status: 404 })
      if (old.status !== 'buffer') return NextResponse.json({ error: 'Usunąć można tylko dowód z bufora' }, { status: 400 })
      const { error } = await supabase.from('gl_entries').delete().eq('id', String(body.id)).eq('company_id', companyId!)
      if (error) return fail(error)
      return NextResponse.json({ ok: true })
    }
    case 'post': {
      let q = supabase.from('gl_entries').select('id, year, booking_date, entry_no').eq('company_id', companyId!).eq('status', 'buffer').order('booking_date').order('created_at')
      if (Array.isArray(body.ids) && body.ids.length) q = q.in('id', body.ids.map(String))
      else if (/^\d{4}-\d{2}$/.test(String(body.month ?? ''))) {
        const [y, m] = String(body.month).split('-').map(Number)
        q = q.gte('booking_date', `${body.month}-01`).lte('booking_date', new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10))
      } else return NextResponse.json({ error: 'Wskaż dowody albo miesiąc' }, { status: 400 })
      const { data: buf, error } = await q
      if (error) return fail(error)
      let posted = 0
      const nextNo = new Map<number, number>()
      for (const e of buf ?? []) {
        const closed = await ensureYearOpen(companyId!, e.year)
        if (closed) return NextResponse.json({ error: closed }, { status: 400 })
        if (!nextNo.has(e.year)) {
          const { data: last } = await supabase.from('gl_entries').select('entry_no').eq('company_id', companyId!).eq('year', e.year).not('entry_no', 'is', null).order('entry_no', { ascending: false }).limit(1).maybeSingle()
          nextNo.set(e.year, (last?.entry_no ?? 0) + 1)
        }
        const no = nextNo.get(e.year)!
        const { error: ue } = await supabase
          .from('gl_entries')
          .update({ status: 'posted', entry_no: no, posted_by: userId, posted_at: new Date().toISOString(), updated_at: new Date().toISOString() })
          .eq('id', e.id)
          .eq('status', 'buffer')
        if (ue) return fail(ue)
        nextNo.set(e.year, no + 1)
        posted++
      }
      return NextResponse.json({ ok: true, posted })
    }
    case 'close_year':
    case 'reopen_year': {
      const year = Number(body.year)
      if (!Number.isInteger(year)) return NextResponse.json({ error: 'Nieprawidłowy rok' }, { status: 400 })
      await ensureYearOpen(companyId!, year)
      if (body.action === 'close_year') {
        const { count } = await supabase.from('gl_entries').select('id', { count: 'exact', head: true }).eq('company_id', companyId!).eq('year', year).eq('status', 'buffer')
        if (count) return NextResponse.json({ error: `W buforze jest ${count} dowodów. Zaksięguj je albo usuń przed zamknięciem roku.` }, { status: 400 })
      }
      const { error } = await supabase
        .from('gl_fiscal_years')
        .update(body.action === 'close_year' ? { status: 'closed', closed_at: new Date().toISOString(), closed_by: userId } : { status: 'open', closed_at: null, closed_by: null })
        .eq('company_id', companyId!)
        .eq('year', year)
      if (error) return fail(error)
      return NextResponse.json({ ok: true })
    }
    default:
      return NextResponse.json({ error: 'Nieznana akcja' }, { status: 400 })
  }
}
