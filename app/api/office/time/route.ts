import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireAccountantPanel } from '@/lib/auth/company-access'
import { monthRange } from '@/lib/months'
import { inScope, officeCompanies, officeStaff } from '@/lib/office/server'
import { officeContext } from '@/lib/office/time-server'
import {
  DEFAULT_MIN_HOURLY_RATE,
  MAX_ENTRY_MINUTES,
  autoAsEntries,
  autoTrackedCompanies,
  clientProfitReport,
  parseDuration,
  sortProfit,
  staffMonthReport,
  warsawDate,
  type TimeEntryLike,
} from '@/lib/office/time-core'

export const dynamic = 'force-dynamic'

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/
const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/
const ENTRY_COLS = 'id, user_id, company_id, work_date, started_at, ended_at, minutes, note, source, created_at'
const NO_STORE = { 'Cache-Control': 'no-store' }

interface EntryRow {
  id: string
  user_id: string
  company_id: string
  work_date: string
  started_at: string | null
  ended_at: string | null
  minutes: number
  note: string | null
  source: 'timer' | 'manual' | 'activity' | 'meeting' | 'phone'
  created_at: string
}

const isRunning = (e: Pick<EntryRow, 'source' | 'ended_at'>) => e.source === 'timer' && !e.ended_at
const toLike = (e: EntryRow): TimeEntryLike => ({ user_id: e.user_id, company_id: e.company_id, work_date: e.work_date, minutes: Number(e.minutes) || 0, running: isRunning(e) })
const err = (status: number, error: string) => NextResponse.json({ error }, { status, headers: NO_STORE })
const note = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 500) : null)
const money = (v: unknown): number | null | 'bad' => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(String(v).replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(n) && n >= 0 && n < 1e9 ? Math.round(n * 100) / 100 : 'bad'
}

/**
 * GET /api/office/time?month=YYYY-MM
 *   view=mine (domyślnie): mój czas liczony automatycznie przy klientach i moje dodatkowe wpisy (spotkania, telefony) w miesiącu;
 *   view=report: rentowność klientów i rozliczenie pracowników (tylko właściciel / administrator biura).
 */
export async function GET(request: NextRequest) {
  const u = await requireAccountantPanel()
  if (u.error) return u.error
  const month = request.nextUrl.searchParams.get('month') ?? ''
  if (!MONTH_RE.test(month)) return err(400, 'Nieprawidłowy okres')
  const view = request.nextUrl.searchParams.get('view') ?? 'mine'
  const { from, to } = monthRange(month)
  const supabase = createServiceRoleClient()
  const [allCompanies, { owner, office, memberships }] = await Promise.all([
    officeCompanies(u.scope).catch(() => []),
    officeContext(u.user, u.scope, request.nextUrl.searchParams.get('office')),
  ])
  // Firma biura (wybrana przez osobę, ?office=) to nie klient: nie liczy się do czasu ani rentowności.
  // Inne firmy Właściciela zostają (księgowa, która dodała klienta, jest też Właścicielem firmy klienta).
  const companies = allCompanies.filter(c => c.id !== office)
  const ids = companies.map(c => c.id)
  const inIds = ids.length ? ids : ['__none__']
  const companyList = companies.map(c => ({ id: c.id, name: c.name, nip: c.nip }))

  if (view === 'report') {
    if (!owner) return err(403, 'Raport widzi tylko właściciel albo administrator biura')
    const [entries, autoRows, settings, staff, minRate] = await Promise.all([
      supabase.from('office_time_entries').select(ENTRY_COLS).in('company_id', inIds).gte('work_date', from).lte('work_date', to).limit(20000),
      supabase.from('office_time_auto').select('user_id, company_id, work_date, seconds').in('company_id', inIds).gte('work_date', from).lte('work_date', to).limit(50000),
      supabase.from('office_client_settings').select('company_id, monthly_fee').in('company_id', inIds),
      officeStaff(ids),
      supabase.from('office_time_settings').select('min_hourly_rate').eq('user_id', u.user.id).maybeSingle(),
    ])
    if (entries.error) return err(500, entries.error.message)
    const rows = (entries.data ?? []) as EntryRow[]
    const people = new Map(staff.map(s => [s.id, s.name]))
    if (!people.has(u.user.id)) people.set(u.user.id, u.user.name || u.user.email)
    const auto = autoAsEntries((autoRows.data ?? []) as { user_id: string; company_id: string; work_date: string; seconds: number }[])
    for (const e of [...rows, ...auto]) if (!people.has(e.user_id)) people.set(e.user_id, '')
    const missing = [...people.entries()].filter(([, n]) => !n).map(([id]) => id)
    if (missing.length) {
      const { data } = await supabase.from('users').select('id, name, email').in('id', missing)
      for (const p of data ?? []) people.set(p.id as string, (p.name as string) || (p.email as string) || 'Bez nazwy')
    }
    const { data: rateRows } = await supabase.from('office_staff_rates').select('user_id, hourly_cost').in('user_id', [...people.keys()])
    const rates = Object.fromEntries((rateRows ?? []).map(r => [r.user_id as string, Number(r.hourly_cost)]))
    const fees = Object.fromEntries((settings.data ?? []).map(s => [s.company_id as string, s.monthly_fee == null ? null : Number(s.monthly_fee)]))
    const min = minRate.data?.min_hourly_rate != null ? Number(minRate.data.min_hourly_rate) : DEFAULT_MIN_HOURLY_RATE
    const extra = rows.map(toLike)
    const likes = [...auto, ...extra]
    const sumBy = (list: TimeEntryLike[], id: string) => list.filter(e => e.company_id === id && !e.running).reduce((a, e) => a + e.minutes, 0)
    const clients = clientProfitReport(ids, likes, fees, rates, min)
      .map(p => ({
        ...p,
        name: companyList.find(c => c.id === p.company_id)?.name ?? '',
        nip: companyList.find(c => c.id === p.company_id)?.nip ?? null,
        auto_minutes: sumBy(auto, p.company_id),
        extra_minutes: sumBy(extra, p.company_id),
      }))
      .sort(sortProfit)
    const staffRows = staffMonthReport([...people.keys()], likes, rates).map(s => ({ ...s, name: people.get(s.user_id) || 'Bez nazwy' }))
    const total = clients.reduce((a, c) => ({ minutes: a.minutes + c.minutes, fee: a.fee + (c.fee ?? 0), cost: a.cost + c.labor_cost }), { minutes: 0, fee: 0, cost: 0 })
    return NextResponse.json(
      {
        month,
        min_hourly_rate: min,
        clients,
        staff: staffRows,
        people: [...people.entries()].map(([id, name]) => ({ id, name, hourly_cost: rates[id] ?? null })),
        total,
      },
      { headers: NO_STORE },
    )
  }

  const tracked = new Set(autoTrackedCompanies(memberships, office))
  const [mine, autoRows] = await Promise.all([
    supabase.from('office_time_entries').select(ENTRY_COLS).eq('user_id', u.user.id).gte('work_date', from).lte('work_date', to).order('work_date', { ascending: false }).order('created_at', { ascending: false }).limit(2000),
    supabase.from('office_time_auto').select('company_id, work_date, seconds').eq('user_id', u.user.id).gte('work_date', from).lte('work_date', to).order('work_date', { ascending: false }).limit(5000),
  ])
  if (mine.error) return err(500, mine.error.message)
  const entries = (mine.data ?? []) as EntryRow[]
  return NextResponse.json(
    {
      month,
      can_report: owner,
      companies: companyList,
      entries: entries.filter(e => !isRunning(e)),
      auto: ((autoRows.data ?? []) as { company_id: string; work_date: string; seconds: number }[]).filter(r => r.seconds > 0 && r.company_id !== office),
      tracked_companies: ids.filter(id => tracked.has(id)),
    },
    { headers: NO_STORE },
  )
}

/**
 * POST
 *  { action: 'add', company_id, work_date, duration, note?, source? } – dodatkowy czas: spotkanie ('meeting'), telefon ('phone'), inne ('manual');
 *  { action: 'update', id, company_id?, work_date?, duration?, note? } / { action: 'delete', id } – tylko własne wpisy;
 *  właściciel biura: { action: 'fee', company_id, monthly_fee }, { action: 'rate', user_id, hourly_cost }, { action: 'min_rate', value }.
 */
export async function POST(request: NextRequest) {
  const u = await requireAccountantPanel()
  if (u.error) return u.error
  const body = await request.json().catch(() => ({}))
  const supabase = createServiceRoleClient()
  const now = new Date()

  switch (body.action) {
    case 'add': {
      const companyId = String(body.company_id ?? '')
      if (!inScope(u.scope, companyId)) return err(403, 'Brak dostępu do firmy')
      if ((await officeContext(u.user, u.scope, typeof body.office === 'string' ? body.office : null)).office === companyId) {
        return err(400, 'Це компанія вашого бюро, а не клієнт бюро')
      }
      const workDate = String(body.work_date ?? '')
      const minutes = parseDuration(body.duration ?? body.minutes)
      if (!DATE_RE.test(workDate)) return err(400, 'Podaj datę')
      if (!minutes) return err(400, `Podaj czas, np. 45 min, 1:30 albo 1,5 h (najwyżej ${MAX_ENTRY_MINUTES / 60} h)`)
      if (workDate > warsawDate(now)) return err(400, 'Nie można wpisać czasu na przyszły dzień')
      const source = ['meeting', 'phone', 'activity'].includes(body.source) ? body.source : 'manual'
      const { data, error } = await supabase
        .from('office_time_entries')
        .insert({ user_id: u.user.id, company_id: companyId, work_date: workDate, minutes, note: note(body.note), source })
        .select(ENTRY_COLS)
        .single()
      if (error) return err(500, error.message)
      return NextResponse.json({ ok: true, entry: data })
    }
    case 'update':
    case 'delete': {
      const id = String(body.id ?? '')
      const { data: cur } = await supabase.from('office_time_entries').select(ENTRY_COLS).eq('id', id).maybeSingle()
      const entry = cur as EntryRow | null
      if (!entry || entry.user_id !== u.user.id) return err(404, 'Nie znaleziono wpisu')
      if (body.action === 'delete') {
        const { error } = await supabase.from('office_time_entries').delete().eq('id', id)
        if (error) return err(500, error.message)
        return NextResponse.json({ ok: true })
      }
      if (isRunning(entry)) return err(400, 'Najpierw zatrzymaj timer')
      const patch: Record<string, unknown> = { updated_at: now.toISOString() }
      if (body.company_id !== undefined) {
        if (!inScope(u.scope, String(body.company_id))) return err(403, 'Brak dostępu do firmy')
        patch.company_id = String(body.company_id)
      }
      if (body.work_date !== undefined) {
        if (!DATE_RE.test(String(body.work_date)) || String(body.work_date) > warsawDate(now)) return err(400, 'Nieprawidłowa data')
        patch.work_date = String(body.work_date)
      }
      if (body.duration !== undefined) {
        const minutes = parseDuration(body.duration)
        if (!minutes) return err(400, 'Podaj czas, np. 45 min, 1:30 albo 1,5 h')
        patch.minutes = minutes
      }
      if (body.note !== undefined) patch.note = note(body.note)
      if (['meeting', 'phone', 'manual'].includes(body.source)) patch.source = body.source
      const { data, error } = await supabase.from('office_time_entries').update(patch).eq('id', id).select(ENTRY_COLS).single()
      if (error) return err(500, error.message)
      return NextResponse.json({ ok: true, entry: data })
    }
    case 'fee':
    case 'rate':
    case 'min_rate': {
      if (!(await officeContext(u.user, u.scope, typeof body.office === 'string' ? body.office : null)).owner) return err(403, 'Tylko właściciel albo administrator biura')
      if (body.action === 'fee') {
        const companyId = String(body.company_id ?? '')
        if (!inScope(u.scope, companyId)) return err(403, 'Brak dostępu do firmy')
        const fee = money(body.monthly_fee)
        if (fee === 'bad') return err(400, 'Nieprawidłowa kwota opłaty')
        const { error } = await supabase
          .from('office_client_settings')
          .upsert({ company_id: companyId, monthly_fee: fee, updated_by: u.user.id, updated_at: now.toISOString() }, { onConflict: 'company_id' })
        if (error) return err(500, error.message)
        return NextResponse.json({ ok: true })
      }
      if (body.action === 'rate') {
        const userId = String(body.user_id ?? '')
        const staff = await officeStaff(u.scope ?? [])
        if (userId !== u.user.id && u.scope !== null && !staff.some(s => s.id === userId)) return err(403, 'Ta osoba nie pracuje przy Twoich klientach')
        const rate = money(body.hourly_cost)
        if (rate === 'bad') return err(400, 'Nieprawidłowy koszt godziny')
        const q = rate === null
          ? supabase.from('office_staff_rates').delete().eq('user_id', userId)
          : supabase.from('office_staff_rates').upsert({ user_id: userId, hourly_cost: rate, updated_by: u.user.id, updated_at: now.toISOString() }, { onConflict: 'user_id' })
        const { error } = await q
        if (error) return err(500, error.message)
        return NextResponse.json({ ok: true })
      }
      const value = money(body.value)
      if (value === null || value === 'bad') return err(400, 'Podaj próg stawki w грн za godzinę')
      const { error } = await supabase.from('office_time_settings').upsert({ user_id: u.user.id, min_hourly_rate: value, updated_at: now.toISOString() }, { onConflict: 'user_id' })
      if (error) return err(500, error.message)
      return NextResponse.json({ ok: true })
    }
  }
  return err(400, 'Nieznana akcja')
}
