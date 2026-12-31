import { safeErrorText } from '@/lib/security/safe-error'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { accountantCompanyIds, officeWriteBlocked, requireAccountantPanel } from '@/lib/auth/company-access'
import { currentMonth, monthRange } from '@/lib/months'
import { inScope, officeCompanies, officeStaff } from '@/lib/office/server'
import { officeContext, otherOfficeUsers } from '@/lib/office/time-server'
import { officeClientTime, stampOffice, visibleInOffice } from '@/lib/office/time-scope'
import { officeRows, officeView } from '@/lib/office/office-rows'
import {
  DEFAULT_MIN_HOURLY_RATE,
  MAX_ENTRY_MINUTES,
  autoAsEntries,
  autoTrackedCompanies,
  clientProfitReport,
  formatMinutes,
  parseDuration,
  sortProfit,
  staffMonthReport,
  warsawDate,
  type TimeEntryLike,
} from '@/lib/office/time-core'
import { approvalView, officeApprovals } from '@/lib/office/time-approvals'
import { parseApproval } from '@/lib/office/time-approvals-core'
import { officeRevenue } from '@/lib/office/client-revenue'
import { revenueBasis, type ClientRevenue } from '@/lib/office/client-revenue-core'
import { allRows, rowsIn } from '@/lib/supabase/fetch-all'
import { isRequestRepeat, parseRequestKey } from '@/lib/http/request-key'

export const dynamic = 'force-dynamic'

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/
const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/
const ENTRY_COLS =
  'id, user_id, company_id, work_date, started_at, ended_at, minutes, note, source, created_at, office_key'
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
  office_key?: string | null
}

const isRunning = (e: Pick<EntryRow, 'source' | 'ended_at'>) => e.source === 'timer' && !e.ended_at
const toLike = (e: EntryRow): TimeEntryLike => ({
  user_id: e.user_id,
  company_id: e.company_id,
  work_date: e.work_date,
  minutes: Number(e.minutes) || 0,
  running: isRunning(e),
})
const err = (status: number, error: string) =>
  NextResponse.json({ error: safeErrorText(error) }, { status, headers: NO_STORE })
const note = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 500) : null)
const money = (v: unknown): number | null | 'bad' => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(String(v).replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(n) && n >= 0 && n < 1e9 ? Math.round(n * 100) / 100 : 'bad'
}

/**
 * Klucz biura dla kosztu godziny pracowników (office_staff_rates.office_key, migracja 395): id firmy biura
 * albo 'user:<id>' (biuro bez osobnej firmy). Drugi klucz – stawki zapisane przez tę osobę przed migracją
 * (ten sam 'user:<id>'), czytane tylko, gdy w biurze nie ma nowszej. Stawki innego biura nie są widoczne.
 */
function rateKeys(userId: string, office: string | null): string[] {
  const own = `user:${userId}`
  return office ? [office, own] : [own]
}

async function staffRates(
  supabase: ReturnType<typeof createServiceRoleClient>,
  keys: string[],
  userIds: string[],
): Promise<Record<string, number>> {
  if (!userIds.length) return {}
  const { data, error } = await supabase
    .from('office_staff_rates')
    .select('office_key, user_id, hourly_cost')
    .in('office_key', keys)
    .in('user_id', userIds)
  if (error) throw new Error(error.message)
  const out: Record<string, number> = {}
  // Najpierw klucze o niższym priorytecie, potem właściwy – nadpisuje
  for (const key of [...keys].reverse())
    for (const r of (data ?? []) as { office_key: string; user_id: string; hourly_cost: number }[])
      if (r.office_key === key) out[r.user_id] = Number(r.hourly_cost)
  return out
}

/**
 * GET /api/office/time?month=YYYY-MM
 *   view=mine (domyślnie): mój czas liczony automatycznie przy klientach i moje dodatkowe wpisy (spotkania, telefony) w miesiącu;
 *   view=report: rentowność klientów i rozliczenie pracowników (tylko właściciel / administrator biura);
 *   view=approval&client=<firma klienta>: czas z licznika przy kliencie do zatwierdzenia na fakturę (jak wyżej).
 */
export async function GET(request: NextRequest) {
  try {
    return await readTime(request)
  } catch (e) {
    // Nieudany odczyt nie może wyglądać jak brak czasu albo brak klientów
    return err(500, (e as Error).message)
  }
}

async function readTime(request: NextRequest) {
  const u = await requireAccountantPanel()
  if (u.error) return u.error
  const month = request.nextUrl.searchParams.get('month') ?? ''
  if (!MONTH_RE.test(month)) return err(400, 'Nieprawidłowy okres')
  const view = request.nextUrl.searchParams.get('view') ?? 'mine'
  const { from, to } = monthRange(month)
  const supabase = createServiceRoleClient()
  const [allCompanies, { owner, office, memberships }] = await Promise.all([
    officeCompanies(u.scope),
    officeContext(u.user, u.scope, request.nextUrl.searchParams.get('office')),
  ])
  // Firma biura (wybrana przez osobę, ?office=) to nie klient: nie liczy się do czasu ani rentowności.
  // Inne firmy Właściciela zostają (księgowa, która dodała klienta, jest też Właścicielem firmy klienta).
  const companies = allCompanies.filter(c => c.id !== office)
  const ids = companies.map(c => c.id)
  const inIds = ids.length ? ids : ['__none__']
  const companyList = companies.map(c => ({ id: c.id, name: c.name, nip: c.nip }))

  if (view === 'approval') {
    const client = request.nextUrl.searchParams.get('client') ?? ''
    if (!owner || !office) return err(403, 'Czas do faktury zatwierdza właściciel albo administrator firmy biura')
    if (!ids.includes(client)) return err(403, 'Brak dostępu do firmy')
    return NextResponse.json(await approvalView(office, client, month), { headers: NO_STORE })
  }

  if (view === 'report') {
    if (!owner) return err(403, 'Raport widzi tylko właściciel albo administrator biura')
    const [entries, autoRows, settings, staff, minRate, revenue, approvals] = await Promise.all([
      allRows(
        supabase
          .from('office_time_entries')
          .select(ENTRY_COLS)
          .in('company_id', inIds)
          .gte('work_date', from)
          .lte('work_date', to),
      ),
      allRows(
        supabase
          .from('office_time_auto')
          .select('user_id, company_id, work_date, seconds, office_key')
          .in('company_id', inIds)
          .gte('work_date', from)
          .lte('work_date', to),
        { key: ['user_id', 'company_id', 'work_date', 'office_key'] },
      ),
      rowsIn(
        inIds,
        part =>
          supabase
            .from('office_client_settings')
            .select('company_id, monthly_fee, office_key, updated_by, updated_at')
            .in('company_id', part),
        { key: ['company_id', 'office_key'] },
      ),
      officeStaff(ids),
      supabase.from('office_time_settings').select('min_hourly_rate').eq('user_id', u.user.id).maybeSingle(),
      office ? officeRevenue(office, companyList, month) : ({} as Record<string, ClientRevenue>),
      office ? officeApprovals(office, ids, [month]) : [],
    ])
    if (entries.error) return err(500, entries.error.message)
    if (autoRows.error) return err(500, autoRows.error.message)
    if (settings.error) return err(500, settings.error.message)
    if (minRate.error) return err(500, minRate.error.message)
    // Klient dwóch biur: opłata tego biura
    const myFees = await officeRows(
      await officeView(u.user.id, ids, { requested: office, all: u.scope === null }),
      settings.data,
      s => String(s.company_id),
    )
    // Wspólny klient dwóch biur: raport nie pokazuje czasu zapisanego dla innego biura ani osób z innego biura (D2-13)
    const allEntries = ((entries.data ?? []) as EntryRow[]).filter(e => visibleInOffice(e, office, u.user.id))
    const allAuto = (
      (autoRows.data ?? []) as {
        user_id: string
        company_id: string
        work_date: string
        seconds: number
        office_key?: string
      }[]
    ).filter(e => visibleInOffice(e, office, u.user.id))
    const foreign = await otherOfficeUsers(office, u.user.id, ids, [
      ...new Set([...staff.map(s => s.id), ...allEntries.map(e => e.user_id), ...allAuto.map(e => e.user_id)]),
    ])
    const rows = allEntries.filter(e => !foreign.has(e.user_id))
    const people = new Map(staff.filter(s => !foreign.has(s.id)).map(s => [s.id, s.name]))
    if (!people.has(u.user.id)) people.set(u.user.id, u.user.name || u.user.email)
    const auto = autoAsEntries(allAuto.filter(e => !foreign.has(e.user_id)))
    for (const e of [...rows, ...auto]) if (!people.has(e.user_id)) people.set(e.user_id, '')
    const missing = [...people.entries()].filter(([, n]) => !n).map(([id]) => id)
    if (missing.length) {
      const { data } = await supabase.from('users').select('id, name, email').in('id', missing)
      for (const p of data ?? []) people.set(p.id as string, (p.name as string) || (p.email as string) || 'Bez nazwy')
    }
    const rates = await staffRates(supabase, rateKeys(u.user.id, office), [...people.keys()])
    const fees = new Map(
      myFees.map(s => [s.company_id as string, s.monthly_fee == null ? null : Number(s.monthly_fee)]),
    )
    const now = currentMonth()
    const basis = new Map(ids.map(id => [id, revenueBasis(fees.get(id) ?? null, revenue[id], month, now)]))
    const min = minRate.data?.min_hourly_rate != null ? Number(minRate.data.min_hourly_rate) : DEFAULT_MIN_HOURLY_RATE
    const extra = rows.map(toLike)
    const likes = [...auto, ...extra]
    const sumBy = (list: TimeEntryLike[], id: string) =>
      Math.round(list.filter(e => e.company_id === id && !e.running).reduce((a, e) => a + e.minutes, 0))
    // Rentowność z wystawionych faktur, a gdy ich jeszcze nie ma – z opłaty miesięcznej (revenue_source mówi, z czego)
    const amounts = Object.fromEntries(ids.map(id => [id, basis.get(id)!.amount]))
    const clients = clientProfitReport(ids, likes, amounts, rates, min)
      .map(({ fee: amount, ...p }) => ({
        ...p,
        fee: fees.get(p.company_id) ?? null,
        revenue: amount,
        revenue_source: basis.get(p.company_id)!.source,
        invoiced: revenue[p.company_id]?.net ?? null,
        invoices: revenue[p.company_id]?.invoices ?? [],
        approved_minutes: approvals.find(a => a.company_id === p.company_id)?.minutes ?? null,
        name: companyList.find(c => c.id === p.company_id)?.name ?? '',
        nip: companyList.find(c => c.id === p.company_id)?.nip ?? null,
        auto_minutes: sumBy(auto, p.company_id),
        extra_minutes: sumBy(extra, p.company_id),
      }))
      .sort(sortProfit)
    const staffRows = staffMonthReport([...people.keys()], likes, rates).map(s => ({
      ...s,
      name: people.get(s.user_id) || 'Bez nazwy',
    }))
    const total = clients.reduce(
      (a, c) => ({
        minutes: a.minutes + c.minutes,
        fee: a.fee + (c.fee ?? 0),
        revenue: a.revenue + (c.revenue ?? 0),
        invoiced: a.invoiced + (c.invoiced ?? 0),
        cost: a.cost + c.labor_cost,
        minutes_without_rate: a.minutes_without_rate + c.minutes_without_rate,
      }),
      { minutes: 0, fee: 0, revenue: 0, invoiced: 0, cost: 0, minutes_without_rate: 0 },
    )
    return NextResponse.json(
      {
        month,
        min_hourly_rate: min,
        clients,
        staff: staffRows,
        people: [...people.entries()].map(([id, name]) => ({ id, name, hourly_cost: rates[id] ?? null })),
        total,
        can_approve: !!office,
      },
      { headers: NO_STORE },
    )
  }

  const tracked = new Set(autoTrackedCompanies(memberships, office))
  const [mine, autoRows] = await Promise.all([
    allRows(
      supabase
        .from('office_time_entries')
        .select(ENTRY_COLS)
        .eq('user_id', u.user.id)
        .gte('work_date', from)
        .lte('work_date', to)
        .order('work_date', { ascending: false })
        .order('created_at', { ascending: false }),
    ),
    allRows(
      supabase
        .from('office_time_auto')
        .select('user_id, company_id, work_date, seconds, office_key')
        .eq('user_id', u.user.id)
        .gte('work_date', from)
        .lte('work_date', to)
        .order('work_date', { ascending: false }),
      { key: ['user_id', 'company_id', 'work_date', 'office_key'] },
    ),
  ])
  if (mine.error) return err(500, mine.error.message)
  if (autoRows.error) return err(500, autoRows.error.message)
  const myOffice = <T extends { office_key?: string | null; user_id: string }>(list: T[]) =>
    list.filter(r => office === null || visibleInOffice(r, office, u.user.id))
  const entries = myOffice((mine.data ?? []) as EntryRow[])
  return NextResponse.json(
    {
      month,
      can_report: owner,
      companies: companyList,
      entries: entries.filter(e => !isRunning(e)),
      auto: myOffice(
        (autoRows.data ?? []) as {
          user_id: string
          company_id: string
          work_date: string
          seconds: number
          office_key?: string
        }[],
      ).filter(r => r.seconds > 0 && r.company_id !== office),
      tracked_companies: ids.filter(id => tracked.has(id)),
    },
    { headers: NO_STORE },
  )
}

/**
 * POST
 *  { action: 'add', company_id, work_date, duration, note?, source? } – dodatkowy czas: spotkanie ('meeting'), telefon ('phone'), inne ('manual');
 *  { action: 'update', id, company_id?, work_date?, duration?, note? } / { action: 'delete', id } – tylko własne wpisy;
 *  właściciel biura: { action: 'fee', company_id, monthly_fee }, { action: 'rate', user_id, hourly_cost }, { action: 'min_rate', value },
 *    { action: 'approve', company_id, month, duration } – czas z licznika do faktury (0 = nie fakturować), { action: 'unapprove', company_id, month }.
 */
export async function POST(request: NextRequest) {
  const u = await requireAccountantPanel({ write: true })
  if (u.error) return u.error
  const body = await request.json().catch(() => ({}))
  const blocked = await officeWriteBlocked(u.user, typeof body.office === 'string' ? body.office : null)
  if (blocked) return blocked
  const supabase = createServiceRoleClient()
  const now = new Date()

  switch (body.action) {
    case 'add': {
      const companyId = String(body.company_id ?? '')
      if (!inScope(u.scope, companyId)) return err(403, 'Brak dostępu do firmy')
      const requested = typeof body.office === 'string' ? body.office : null
      const ctx = await officeContext(u.user, u.scope, requested)
      if (ctx.office === companyId) {
        return err(400, 'Це компанія вашого бюро, а не клієнт бюро')
      }
      const workDate = String(body.work_date ?? '')
      const minutes = parseDuration(body.duration ?? body.minutes)
      if (!DATE_RE.test(workDate)) return err(400, 'Podaj datę')
      if (!minutes) return err(400, `Podaj czas, np. 45 min, 1:30 albo 1,5 h (najwyżej ${MAX_ENTRY_MINUTES / 60} h)`)
      if (workDate > warsawDate(now)) return err(400, 'Nie można wpisać czasu na przyszły dzień')
      let officeKey: string
      try {
        officeKey = await stampOffice(u.user.id, ctx.memberships, requested)
      } catch (e) {
        return err(500, (e as Error).message)
      }
      const key = parseRequestKey(body.request_key)
      const source = ['meeting', 'phone', 'activity'].includes(body.source) ? body.source : 'manual'
      const { data, error } = await supabase
        .from('office_time_entries')
        .insert({
          user_id: u.user.id,
          company_id: companyId,
          work_date: workDate,
          minutes,
          note: note(body.note),
          source,
          office_key: officeKey,
          request_key: key,
        })
        .select(ENTRY_COLS)
        .single()
      // Drugie kliknięcie albo ponowienie po zerwanym połączeniu: oddajemy wpis z pierwszej próby
      if (isRequestRepeat(error)) {
        const { data: saved, error: savedErr } = await supabase
          .from('office_time_entries')
          .select(ENTRY_COLS)
          .eq('user_id', u.user.id)
          .eq('request_key', key!)
          .maybeSingle()
        if (savedErr) return err(500, savedErr.message)
        return NextResponse.json({ ok: true, entry: saved, repeated: true })
      }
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
        if (!DATE_RE.test(String(body.work_date)) || String(body.work_date) > warsawDate(now))
          return err(400, 'Nieprawidłowa data')
        patch.work_date = String(body.work_date)
      }
      if (body.duration !== undefined) {
        const minutes = parseDuration(body.duration)
        if (!minutes) return err(400, 'Podaj czas, np. 45 min, 1:30 albo 1,5 h')
        patch.minutes = minutes
      }
      if (body.note !== undefined) patch.note = note(body.note)
      if (['meeting', 'phone', 'manual'].includes(body.source)) patch.source = body.source
      const { data, error } = await supabase
        .from('office_time_entries')
        .update(patch)
        .eq('id', id)
        .select(ENTRY_COLS)
        .single()
      if (error) return err(500, error.message)
      return NextResponse.json({ ok: true, entry: data })
    }
    case 'approve':
    case 'unapprove': {
      const companyId = String(body.company_id ?? '')
      const month = String(body.month ?? '')
      const ctx = await officeContext(u.user, u.scope, typeof body.office === 'string' ? body.office : null)
      if (!ctx.owner || !ctx.office)
        return err(403, 'Czas do faktury zatwierdza właściciel albo administrator firmy biura')
      if (companyId === ctx.office || !inScope(u.scope, companyId)) return err(403, 'Brak dostępu do firmy')
      if (!MONTH_RE.test(month) || month > currentMonth(now)) return err(400, 'Nieprawidłowy okres')
      const key = { office_id: ctx.office, company_id: companyId, month }
      if (body.action === 'unapprove') {
        const { error } = await supabase
          .from('office_time_approvals')
          .delete()
          .eq('office_id', key.office_id)
          .eq('company_id', companyId)
          .eq('month', month)
        if (error) return err(500, error.message)
        return NextResponse.json({ ok: true })
      }
      const minutes = parseApproval(body.duration)
      if (minutes === null) return err(400, 'Podaj czas, np. 3:30, 3,5 h albo 0, gdy nie fakturujesz')
      let tracked: number
      try {
        const { from, to } = monthRange(month)
        tracked = Math.round((await officeClientTime(ctx.office, companyId, from, to)).autoSeconds / 60)
      } catch (e) {
        return err(500, (e as Error).message)
      }
      if (minutes > tracked)
        return err(
          400,
          `Licznik ma ${formatMinutes(tracked)}. Pracę poza programem dopisz w „Mój czas” → „Spotkania i czas poza programem”`,
        )
      const { error } = await supabase
        .from('office_time_approvals')
        .upsert(
          { ...key, minutes, tracked_minutes: tracked, approved_by: u.user.id, approved_at: now.toISOString() },
          { onConflict: 'office_id,company_id,month' },
        )
      if (error) return err(500, error.message)
      return NextResponse.json({ ok: true, minutes })
    }
    case 'fee':
    case 'rate':
    case 'min_rate': {
      const ctx = await officeContext(u.user, u.scope, typeof body.office === 'string' ? body.office : null)
      if (!ctx.owner) return err(403, 'Tylko właściciel albo administrator biura')
      if (body.action === 'fee') {
        const companyId = String(body.company_id ?? '')
        if (!inScope(u.scope, companyId)) return err(403, 'Brak dostępu do firmy')
        // Opłatę klienta ustawia jego księgowa (rola Księgowa w firmie klienta), nie właściciel klienta z kontem biura (E-3)
        if (u.scope !== null && !(await accountantCompanyIds(u.user.id)).includes(companyId))
          return err(403, 'Opłatę ustawia księgowa tej firmy')
        const fee = money(body.monthly_fee)
        if (fee === 'bad') return err(400, 'Nieprawidłowa kwota opłaty')
        const saved = await supabase
          .from('office_client_settings')
          .select('office_key, updated_by, updated_at')
          .eq('company_id', companyId)
        if (saved.error) return err(500, saved.error.message)
        const view = await officeView(u.user.id, u.scope ?? [companyId], {
          requested: ctx.office,
          all: u.scope === null,
        })
        const [mine] = await officeRows(view, saved.data, () => companyId)
        const { error } = await supabase.from('office_client_settings').upsert(
          {
            company_id: companyId,
            office_key: mine?.office_key ?? view.key,
            monthly_fee: fee,
            updated_by: u.user.id,
            updated_at: now.toISOString(),
          },
          { onConflict: 'company_id,office_key' },
        )
        if (error) return err(500, error.message)
        return NextResponse.json({ ok: true })
      }
      if (body.action === 'rate') {
        const userId = String(body.user_id ?? '')
        const staff = await officeStaff(u.scope ?? [])
        if (userId !== u.user.id && u.scope !== null && !staff.some(s => s.id === userId))
          return err(403, 'Ta osoba nie pracuje przy Twoich klientach')
        const rate = money(body.hourly_cost)
        if (rate === 'bad') return err(400, 'Nieprawidłowy koszt godziny')
        // Stawka tylko tego biura – inne biuro tej osoby ma swoją
        const officeKey = rateKeys(u.user.id, ctx.office)[0]
        const q =
          rate === null
            ? supabase.from('office_staff_rates').delete().eq('office_key', officeKey).eq('user_id', userId)
            : supabase.from('office_staff_rates').upsert(
                {
                  office_key: officeKey,
                  user_id: userId,
                  hourly_cost: rate,
                  updated_by: u.user.id,
                  updated_at: now.toISOString(),
                },
                { onConflict: 'office_key,user_id' },
              )
        const { error } = await q
        if (error) return err(500, error.message)
        return NextResponse.json({ ok: true })
      }
      const value = money(body.value)
      if (value === null || value === 'bad') return err(400, 'Podaj próg stawki w грн za godzinę')
      const { error } = await supabase
        .from('office_time_settings')
        .upsert(
          { user_id: u.user.id, min_hourly_rate: value, updated_at: now.toISOString() },
          { onConflict: 'user_id' },
        )
      if (error) return err(500, error.message)
      return NextResponse.json({ ok: true })
    }
  }
  return err(400, 'Nieznana akcja')
}
