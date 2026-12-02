import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireAccountantPanel } from '@/lib/auth/company-access'
import { monthRange } from '@/lib/months'
import { inScope, officeCompanies, officeStaff } from '@/lib/office/server'
import { isOfficeOwner } from '@/lib/office/time-server'
import {
  DEFAULT_MIN_HOURLY_RATE,
  MAX_ENTRY_MINUTES,
  activitySuggestions,
  clientProfitReport,
  parseDuration,
  sortProfit,
  staffMonthReport,
  timerMinutes,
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
  source: 'timer' | 'manual' | 'activity'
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
 *   view=mine (domyślnie): mój timer, moje wpisy w miesiącu, podpowiedzi z aktywności w panelu klienta;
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
  const [companies, owner] = await Promise.all([officeCompanies(u.scope).catch(() => []), isOfficeOwner(u.user, u.scope)])
  const ids = companies.map(c => c.id)
  const inIds = ids.length ? ids : ['__none__']
  const companyList = companies.map(c => ({ id: c.id, name: c.name, nip: c.nip }))

  if (view === 'report') {
    if (!owner) return err(403, 'Raport widzi tylko właściciel albo administrator biura')
    const [entries, settings, staff, minRate] = await Promise.all([
      supabase.from('office_time_entries').select(ENTRY_COLS).in('company_id', inIds).gte('work_date', from).lte('work_date', to).limit(20000),
      supabase.from('office_client_settings').select('company_id, monthly_fee').in('company_id', inIds),
      officeStaff(ids),
      supabase.from('office_time_settings').select('min_hourly_rate').eq('user_id', u.user.id).maybeSingle(),
    ])
    if (entries.error) return err(500, entries.error.message)
    const rows = (entries.data ?? []) as EntryRow[]
    const people = new Map(staff.map(s => [s.id, s.name]))
    if (!people.has(u.user.id)) people.set(u.user.id, u.user.name || u.user.email)
    for (const e of rows) if (!people.has(e.user_id)) people.set(e.user_id, '')
    const missing = [...people.entries()].filter(([, n]) => !n).map(([id]) => id)
    if (missing.length) {
      const { data } = await supabase.from('users').select('id, name, email').in('id', missing)
      for (const p of data ?? []) people.set(p.id as string, (p.name as string) || (p.email as string) || 'Bez nazwy')
    }
    const { data: rateRows } = await supabase.from('office_staff_rates').select('user_id, hourly_cost').in('user_id', [...people.keys()])
    const rates = Object.fromEntries((rateRows ?? []).map(r => [r.user_id as string, Number(r.hourly_cost)]))
    const fees = Object.fromEntries((settings.data ?? []).map(s => [s.company_id as string, s.monthly_fee == null ? null : Number(s.monthly_fee)]))
    const min = minRate.data?.min_hourly_rate != null ? Number(minRate.data.min_hourly_rate) : DEFAULT_MIN_HOURLY_RATE
    const likes = rows.map(toLike)
    const clients = clientProfitReport(ids, likes, fees, rates, min)
      .map(p => ({ ...p, name: companyList.find(c => c.id === p.company_id)?.name ?? '', nip: companyList.find(c => c.id === p.company_id)?.nip ?? null }))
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
        running: rows.filter(isRunning).map(e => ({ user_id: e.user_id, company_id: e.company_id, started_at: e.started_at })),
        total,
      },
      { headers: NO_STORE },
    )
  }

  const [mine, running, activity] = await Promise.all([
    supabase.from('office_time_entries').select(ENTRY_COLS).eq('user_id', u.user.id).gte('work_date', from).lte('work_date', to).order('work_date', { ascending: false }).order('created_at', { ascending: false }).limit(2000),
    supabase.from('office_time_entries').select(ENTRY_COLS).eq('user_id', u.user.id).eq('source', 'timer').is('ended_at', null).maybeSingle(),
    supabase.from('user_activity_daily').select('day, company_id, seconds').eq('user_id', u.user.id).gte('day', from).lte('day', to).in('company_id', inIds).limit(5000),
  ])
  if (mine.error) return err(500, mine.error.message)
  const entries = (mine.data ?? []) as EntryRow[]
  const suggestions = activitySuggestions(
    (activity.data ?? []) as { day: string; company_id: string | null; seconds: number }[],
    entries.map(toLike),
    new Set(ids),
  )
  return NextResponse.json(
    { month, can_report: owner, companies: companyList, running: running.data ?? null, entries: entries.filter(e => !isRunning(e)), suggestions },
    { headers: NO_STORE },
  )
}

/**
 * POST
 *  { action: 'start', company_id, note? } – włącza timer (poprzedni, jeśli liczy, zatrzymuje i zapisuje);
 *  { action: 'stop', note? } – zatrzymuje timer i zapisuje czas;
 *  { action: 'add', company_id, work_date, duration, note?, source? } – ręczny wpis (source 'activity' z podpowiedzi);
 *  { action: 'update', id, company_id?, work_date?, duration?, note? } / { action: 'delete', id } – tylko własne wpisy;
 *  właściciel biura: { action: 'fee', company_id, monthly_fee }, { action: 'rate', user_id, hourly_cost }, { action: 'min_rate', value }.
 */
export async function POST(request: NextRequest) {
  const u = await requireAccountantPanel()
  if (u.error) return u.error
  const body = await request.json().catch(() => ({}))
  const supabase = createServiceRoleClient()
  const now = new Date()

  const stopRunning = async (extraNote?: string | null) => {
    const { data } = await supabase.from('office_time_entries').select(ENTRY_COLS).eq('user_id', u.user.id).eq('source', 'timer').is('ended_at', null).maybeSingle()
    const run = data as EntryRow | null
    if (!run) return null
    const minutes = run.started_at ? timerMinutes(run.started_at, now) : 0
    const patch: Record<string, unknown> = { ended_at: now.toISOString(), minutes, updated_at: now.toISOString() }
    if (extraNote) patch.note = run.note ? `${run.note}; ${extraNote}`.slice(0, 500) : extraNote
    // Krótszy niż minuta przebieg nie zostawia pustego wpisu
    if (minutes <= 0) await supabase.from('office_time_entries').delete().eq('id', run.id)
    else await supabase.from('office_time_entries').update(patch).eq('id', run.id)
    return { ...run, ...patch } as EntryRow
  }

  switch (body.action) {
    case 'start': {
      const companyId = String(body.company_id ?? '')
      if (!inScope(u.scope, companyId)) return err(403, 'Brak dostępu do firmy')
      const stopped = await stopRunning()
      const { data, error } = await supabase
        .from('office_time_entries')
        .insert({ user_id: u.user.id, company_id: companyId, work_date: warsawDate(now), started_at: now.toISOString(), minutes: 0, source: 'timer', note: note(body.note) })
        .select(ENTRY_COLS)
        .single()
      if (error) return err(500, error.message)
      return NextResponse.json({ ok: true, running: data, stopped })
    }
    case 'stop': {
      const stopped = await stopRunning(note(body.note))
      if (!stopped) return err(404, 'Timer nie jest włączony')
      return NextResponse.json({ ok: true, stopped })
    }
    case 'add': {
      const companyId = String(body.company_id ?? '')
      if (!inScope(u.scope, companyId)) return err(403, 'Brak dostępu do firmy')
      const workDate = String(body.work_date ?? '')
      const minutes = parseDuration(body.duration ?? body.minutes)
      if (!DATE_RE.test(workDate)) return err(400, 'Podaj datę')
      if (!minutes) return err(400, `Podaj czas, np. 45 min, 1:30 albo 1,5 h (najwyżej ${MAX_ENTRY_MINUTES / 60} h)`)
      if (workDate > warsawDate(now)) return err(400, 'Nie można wpisać czasu na przyszły dzień')
      const source = body.source === 'activity' ? 'activity' : 'manual'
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
      const { data, error } = await supabase.from('office_time_entries').update(patch).eq('id', id).select(ENTRY_COLS).single()
      if (error) return err(500, error.message)
      return NextResponse.json({ ok: true, entry: data })
    }
    case 'fee':
    case 'rate':
    case 'min_rate': {
      if (!(await isOfficeOwner(u.user, u.scope))) return err(403, 'Tylko właściciel albo administrator biura')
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
      if (value === null || value === 'bad') return err(400, 'Podaj próg stawki w zł za godzinę')
      const { error } = await supabase.from('office_time_settings').upsert({ user_id: u.user.id, min_hourly_rate: value, updated_at: now.toISOString() }, { onConflict: 'user_id' })
      if (error) return err(500, error.message)
      return NextResponse.json({ ok: true })
    }
  }
  return err(400, 'Nieznana akcja')
}
