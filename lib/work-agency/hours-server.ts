import type { CompanyAccess } from '@/lib/auth/company-access'
import type { MonthRow } from '@/lib/hr/attendance/rows'
import { mergeIntoMonth, normalizeRows, periodRe, rowTotal, sheetTotal } from '@/lib/hr/timesheets/core'
import { timesheetRowSchema } from '@/lib/hr/timesheets/schema'
import { firmVat } from '@/lib/service-orders/core'
import { invoiceItem, type ModuleInvoice } from '@/lib/modules/invoice-source'
import { allRows } from '@/lib/supabase/fetch-all'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { sendPushToUser } from '@/lib/push/send'
import { agencyKeys, canView, isAgencyOnly, isTeamAdminRole, moduleLevels } from '@/lib/team'
import { isDate, isUuid, str, todayLocal } from '@/lib/vehicle-history/core'
import { clientKey, takesWorkers, workerName, type AgencyWorker, type Order, type Placement } from './core'
import { allowedDays, orderRates, payrollRows, takeBack, unchecked, type AgencySheet, type HoursData } from './hours'
import { ownProject } from './roles'
import { agencyKey, type Agency } from './scope'
import { agencyOrders } from './server'

/** Godziny z projektów – zapis i odczyt (tylko serwer). Dostęp do firmy i modułu sprawdza trasa. */

const db = () => createServiceRoleClient()
type R<X> = X | { error: string }
type Body = Record<string, unknown>
const now = () => new Date().toISOString()
const COLS =
  'id, order_id, period, rows, status, submitted_at, submitted_by, submitted_name, note, checked, approved_name, approved_on, rates, payroll_at, invoice_id, updated_at'
type Row = AgencySheet & { submitted_by: string | null }
const CHANGED = 'Ktoś zmienił te godziny w międzyczasie. Odśwież stronę i sprawdź je jeszcze raz.'
const WRONG_MONTH = 'Wybierz miesiąc.'
const isPeriod = (v: unknown): v is string => typeof v === 'string' && periodRe.test(v)

export const canSendToPayroll = (a: CompanyAccess) => a.isSuperAdmin || (!a.ownOnly && a.permissions.includes('hr'))
const canInvoice = (a: CompanyAccess) =>
  a.isSuperAdmin || (!a.ownOnly && a.permissions.includes('invoices') && canView(a.role, a.permissions, 'invoices'))

/** Brygadzista nie dostaje stawek. */
const shown = ({ submitted_by: _by, ...r }: Row, access: CompanyAccess): AgencySheet =>
  access.agency ? { ...r, rates: null } : r

/** Zamówienie w jednej z tych agencji, a dla brygadzisty także w jego projekcie. */
const mayOpen = (o: Order, agencies: Agency[], access: CompanyAccess) =>
  agencies.some(a => a.id === (o.agency_id ?? null)) && ownProject(access.agency, o.project_id)

export async function loadHours(
  companyId: string,
  agency: Agency,
  period: unknown,
  access: CompanyAccess,
): Promise<R<HoursData>> {
  if (!isPeriod(period)) return { error: WRONG_MONTH }
  const { data, error } = await allRows(
    db().from('agency_timesheets').select(COLS).eq('company_id', companyId).eq('period', period).order('id'),
  )
  if (error) return { error: error.message }
  const found = (data ?? []) as unknown as Row[]
  const mine = await agencyOrders(companyId, [...new Set(found.map(r => r.order_id))])
  if ('error' in mine) return mine
  const ids = new Set(mine.orders.filter(o => mayOpen(o, [agency], access)).map(o => o.id))
  const rows = found.filter(r => ids.has(r.order_id))
  return {
    sheets: rows.map(r => shown(r, access)),
    payroll: canSendToPayroll(access),
    invoice: canInvoice(access),
  }
}

async function getOrder(companyId: string, id: unknown): Promise<Order | null> {
  if (!isUuid(id)) return null
  const r = await agencyOrders(companyId, [id as string])
  if ('error' in r) throw new Error(r.error)
  return r.orders[0] ?? null
}

async function placementsOf(companyId: string, orderId: string): Promise<Placement[]> {
  const { data, error } = await allRows(
    db()
      .from('agency_placements')
      .select('id, company_id, order_id, worker_id, start_date, end_date')
      .eq('company_id', companyId)
      .eq('order_id', orderId)
      .order('id'),
  )
  if (error) throw new Error(error.message)
  return (data ?? []) as unknown as Placement[]
}

/** Pracownicy stanowiska w miesiącu – do odczytu zdjęcia listy (bez reszty kartoteki). */
export async function orderWorkers(
  companyId: string,
  agencies: Agency[],
  orderId: unknown,
  period: string,
  access: CompanyAccess,
) {
  const order = await getOrder(companyId, orderId)
  if (!order || !mayOpen(order, agencies, access)) return []
  const ids = [
    ...new Set(
      (await placementsOf(companyId, order.id))
        .filter((p, _, all) => allowedDays(all, order.id, p.worker_id, period).some(Boolean))
        .map(p => p.worker_id),
    ),
  ]
  if (!ids.length) return []
  const { data } = await db()
    .from('attendance_workers')
    .select('id, first_name, last_name')
    .eq('company_id', companyId)
    .in('id', ids)
  return (data ?? []) as { id: string; first_name: string; last_name: string }[]
}

export async function saveHours(
  companyId: string,
  agencies: Agency[],
  b: Body,
  access: CompanyAccess,
): Promise<R<AgencySheet>> {
  if (!isPeriod(b.period)) return { error: WRONG_MONTH }
  const order = await getOrder(companyId, b.order_id)
  if (!order || !takesWorkers(order) || !mayOpen(order, agencies, access))
    return { error: 'Nie znaleziono stanowiska.' }
  const parsed = timesheetRowSchema.array().max(500).safeParse(b.rows)
  if (!parsed.success) return { error: 'Godziny w jednym dniu to liczba od 0 do 24.' }
  const rows = normalizeRows(b.period, parsed.data).filter(r => rowTotal(r) > 0)
  if (new Set(rows.map(r => r.worker_id)).size !== rows.length)
    return { error: 'Ta sama osoba jest na liście dwa razy.' }
  const placements = await placementsOf(companyId, order.id)
  for (const r of rows) {
    const ok = allowedDays(placements, order.id, r.worker_id, b.period)
    const bad = r.hours.findIndex((h, i) => h > 0 && !ok[i])
    if (bad >= 0)
      return {
        error: `Dzień ${bad + 1}.${b.period.slice(5)}: jedna z osób nie ma wtedy skierowania na to stanowisko. Popraw godziny albo daty skierowania.`,
      }
  }
  const { data: old, error } = await db()
    .from('agency_timesheets')
    .select(COLS)
    .eq('company_id', companyId)
    .eq('order_id', order.id)
    .eq('period', b.period)
    .maybeSingle()
  if (error) return { error: error.message }
  const sheet = old as unknown as Row | null
  if (access.agency && sheet && sheet.status !== 'draft')
    return { error: 'Te godziny są już wysłane. Poproś biuro o zwrot, żeby je poprawić.' }
  if (sheet?.status === 'approved') return { error: 'Te godziny są już zatwierdzone. Najpierw cofnij zatwierdzenie.' }
  // Zapis tylko na wersji, którą osoba miała na ekranie
  if ((sheet?.updated_at ?? null) !== (b.updated_at ?? null)) return { error: CHANGED }
  const userId = access.user.id
  // Poprawione wiersze trzeba odhaczyć od nowa
  const same = (id: string) =>
    JSON.stringify(rows.find(r => r.worker_id === id)?.hours) ===
    JSON.stringify(sheet?.rows.find(r => r.worker_id === id)?.hours)
  const q = sheet
    ? db()
        .from('agency_timesheets')
        .update({ rows, checked: sheet.checked.filter(same), updated_by: userId, updated_at: now() })
        .eq('id', sheet.id)
        .eq('status', sheet.status)
        .eq('updated_at', sheet.updated_at)
    : db()
        .from('agency_timesheets')
        .insert({ company_id: companyId, order_id: order.id, period: b.period, rows, created_by: userId })
  const { data, error: e } = await q.select(COLS).maybeSingle()
  if (e) return { error: e.code === '23505' ? CHANGED : e.message }
  return data ? shown(data as unknown as Row, access) : { error: CHANGED }
}

/**
 * Droga listy: brygadzista wysyła → biuro odhacza osoby i zatwierdza (zamrożone stawki) albo zwraca z uwagą.
 * Zatwierdzenie można cofnąć, dopóki nie ma faktury.
 */
export async function changeSheet(
  companyId: string,
  id: string,
  b: Body,
  access: CompanyAccess,
): Promise<R<AgencySheet & { kadry?: string }>> {
  const { data: old, error } = await db()
    .from('agency_timesheets')
    .select(COLS)
    .eq('company_id', companyId)
    .eq('id', id)
    .maybeSingle()
  if (error) return { error: error.message }
  const sheet = old as unknown as Row | null
  const order = sheet && (await getOrder(companyId, sheet.order_id))
  if (!sheet || !order || !ownProject(access.agency, order.project_id)) return { error: 'Nie znaleziono godzin.' }
  if (access.agency ? b.action !== 'submit' : b.action === 'submit') return { error: 'Nieznana operacja.' }
  if (b.action !== 'reopen' && b.updated_at !== sheet.updated_at) return { error: CHANGED }
  const checked = Array.isArray(b.checked)
    ? sheet.rows.map(r => r.worker_id).filter(x => (b.checked as unknown[]).includes(x))
    : sheet.checked
  let fields: Body
  if (b.action === 'check') {
    if (sheet.status !== 'submitted') return { error: CHANGED }
    // Bez zmiany wersji listy: odhaczanie kolejnych osób nie wymaga odświeżania
    const { data, error: e } = await db()
      .from('agency_timesheets')
      .update({ checked })
      .eq('id', id)
      .eq('status', 'submitted')
      .eq('updated_at', sheet.updated_at)
      .select(COLS)
      .maybeSingle()
    if (e) return { error: e.message }
    return data ? shown(data as unknown as Row, access) : { error: CHANGED }
  }
  if (b.action === 'submit') {
    if (sheet.status !== 'draft') return { error: CHANGED }
    if (!sheetTotal(sheet.rows)) return { error: 'Najpierw wpisz i zapisz godziny.' }
    fields = {
      status: 'submitted',
      submitted_at: now(),
      submitted_by: access.user.id,
      submitted_name: access.user.name || access.user.email,
      note: str(b.note, 1000),
      checked: [],
    }
  } else if (b.action === 'return') {
    if (sheet.status !== 'submitted') return { error: CHANGED }
    const note = str(b.note, 1000)
    if (!note) return { error: 'Napisz, co poprawić.' }
    fields = { status: 'draft', submitted_at: null, note, checked: [] }
  } else if (b.action === 'approve') {
    if (sheet.status === 'approved') return { error: CHANGED }
    if (sheet.status === 'submitted' && unchecked(sheet.rows, checked).length)
      return { error: 'Najpierw odhacz każdą osobę z godzinami.' }
    if (!sheetTotal(sheet.rows)) return { error: 'Najpierw wpisz i zapisz godziny.' }
    const name = str(b.name, 200)
    if (!name) return { error: 'Wpisz, kto potwierdził godziny.' }
    if (!isDate(b.on) || b.on > todayLocal()) return { error: 'Sprawdź datę potwierdzenia.' }
    if (order.worker_rate === null)
      return { error: 'Wpisz w zamówieniu stawkę pracownika. Bez niej nie policzymy wypłat.' }
    if (order.service !== 'own' && order.client_rate === null)
      return { error: 'Wpisz w zamówieniu stawkę dla firmy. Bez niej nie policzymy faktury.' }
    fields = { status: 'approved', approved_name: name, approved_on: b.on, rates: orderRates(order), checked }
  } else if (b.action === 'reopen') {
    if (sheet.invoice_id) return { error: 'Do tych godzin jest już faktura. Najpierw ją anuluj albo skoryguj.' }
    fields = {
      status: sheet.submitted_at ? 'submitted' : 'draft',
      approved_name: null,
      approved_on: null,
      rates: null,
      payroll_at: null,
    }
  } else return { error: 'Nieznana operacja.' }
  let q = db()
    .from('agency_timesheets')
    .update({ ...fields, updated_by: access.user.id, updated_at: now() })
    .eq('company_id', companyId)
    .eq('id', id)
    .eq('updated_at', sheet.updated_at)
  if (b.action === 'reopen') q = q.is('invoice_id', null)
  const { data, error: e } = await q.select(COLS).maybeSingle()
  if (e) return { error: e.message }
  if (!data) return { error: CHANGED }
  if (b.action === 'reopen' && sheet.payroll_at) {
    const kadry = await backFromPayroll(companyId, sheet)
    return { ...shown(data as unknown as Row, access), kadry }
  }
  if (b.action === 'submit' || b.action === 'return')
    await notify(companyId, data as unknown as Row, order, b.action, sheet.submitted_by)
  return shown(data as unknown as Row, access)
}

/**
 * Po cofnięciu zatwierdzenia zabiera z Kadr godziny, które ta lista tam przekazała. Bez tego osoba skreślona z listy
 * miałaby w Kadrach godziny do wypłaty mimo ponownego przekazania. Zwraca zdanie dla użytkownika.
 */
async function backFromPayroll(companyId: string, sheet: Row): Promise<string> {
  const failed = 'Cofnięto zatwierdzenie, ale godziny zostały w Kadrach. Popraw je w Kadrach ręcznie.'
  const [others, month, people] = await Promise.all([
    allRows(
      db()
        .from('agency_timesheets')
        .select(COLS)
        .eq('company_id', companyId)
        .eq('period', sheet.period)
        .eq('status', 'approved')
        .not('payroll_at', 'is', null)
        .neq('id', sheet.id)
        .order('id'),
    ),
    db()
      .from('attendance_months')
      .select('id, rows, updated_at')
      .eq('company_id', companyId)
      .eq('period', sheet.period)
      .maybeSingle(),
    allRows(
      db().from('attendance_workers').select('id, first_name, last_name').eq('company_id', companyId).order('id'),
    ),
  ])
  if (others.error || month.error || people.error) return failed
  if (!month.data) return 'Cofnięto zatwierdzenie.'
  const rest = (others.data ?? []) as unknown as AgencySheet[]
  const { rows, left } = takeBack(
    (month.data.rows ?? []) as MonthRow[],
    payrollRows([...rest, sheet]),
    payrollRows(rest),
  )
  const saved = await db()
    .from('attendance_months')
    .update({ rows, updated_at: now() })
    .eq('id', month.data.id)
    .eq('updated_at', month.data.updated_at)
    .select('id')
    .maybeSingle()
  if (saved.error || !saved.data) return failed
  if (!left.length) return 'Cofnięto zatwierdzenie i zabrano te godziny z Kadr.'
  const names = ((people.data ?? []) as unknown as Pick<AgencyWorker, 'id' | 'first_name' | 'last_name'>[])
    .filter(p => left.includes(p.id))
    .map(p => workerName(p))
  return `Cofnięto zatwierdzenie. W Kadrach zostały godziny zmienione tam ręcznie: ${names.join(', ')}. Sprawdź je.`
}

/** Dzwonek i telefon: do biura o wysłanych godzinach, do brygadzisty o zwrocie. Błąd nie cofa zapisu. */
async function notify(
  companyId: string,
  s: Row,
  order: Order,
  action: 'submit' | 'return',
  foreman: string | null,
): Promise<void> {
  try {
    const month = `${s.period.slice(5)}.${s.period.slice(0, 4)}`
    const agency = agencyKey({ id: order.agency_id ?? null })
    const url = `/agencja-pracy?tab=godziny&miesiac=${s.period}&agencja=${agency}`
    const title =
      action === 'submit'
        ? `Godziny do sprawdzenia: ${order.client_name}, ${order.job}, ${month}`
        : `Popraw godziny: ${order.client_name}, ${order.job}, ${month}`
    const body =
      action === 'submit'
        ? `${s.submitted_name}: ${String(sheetTotal(s.rows)).replace('.', ',')} godz.${s.note ? ` Uwaga: ${s.note}` : ''}`
        : (s.note ?? '')
    let to = foreman ? [foreman] : []
    if (action === 'submit') {
      const [{ data }] = await Promise.all([
        db().from('company_users').select('user_id, role, permissions').eq('company_id', companyId),
        db()
          .from('client_notifications')
          .insert({
            company_id: companyId,
            title,
            body,
            type: 'system',
            status: 'unread',
            metadata: { kind: 'agency_hours', timesheet_id: s.id, link: url },
          }),
      ])
      to = ((data ?? []) as { user_id: string; role: string; permissions: string[] | null }[])
        .filter(
          m =>
            isTeamAdminRole(m.role) ||
            (moduleLevels(m.role, m.permissions).work_agency === 'full' &&
              (!isAgencyOnly(m.role, m.permissions) || agencyKeys(m.permissions).includes(agency))),
        )
        .map(m => m.user_id)
    }
    await Promise.all(
      [...new Set(to)].map(id =>
        sendPushToUser(id, { title, body, url, companyId, tag: `agency-hours-${s.id}` }).catch(() => 0),
      ),
    )
  } catch (e) {
    console.error('[agencja] powiadomienie o godzinach:', (e as Error).message)
  }
}

export interface PayrollResult {
  sent: number
  /** Osoby, które mają już w Kadrach inne godziny za ten miesiąc: czekamy na potwierdzenie */
  replace: string[]
  /** Stawka w Kadrach inna niż w projekcie: wypłata liczy się według Kadr */
  rates: { name: string; hr: number; project: number }[]
}

/**
 * Zatwierdzone godziny miesiąca → Listy obecności w Kadrach (z nich powstają rachunki i wypłaty).
 * Osoba z kilku projektów dostaje jeden wiersz z sumą. Kolejne przekazanie liczy wszystko od nowa.
 */
export async function sendToPayroll(
  companyId: string,
  period: unknown,
  confirmed: boolean,
  userId: string,
): Promise<R<PayrollResult>> {
  if (!isPeriod(period)) return { error: WRONG_MONTH }
  const { data, error } = await allRows(
    db()
      .from('agency_timesheets')
      .select(COLS)
      .eq('company_id', companyId)
      .eq('period', period)
      .eq('status', 'approved')
      .order('id'),
  )
  if (error) return { error: error.message }
  const sheets = (data ?? []) as unknown as AgencySheet[]
  const rows = payrollRows(sheets)
  if (!rows.length) return { error: 'Nie ma zatwierdzonych godzin w tym miesiącu.' }
  if (rows.some(r => r.hours.some(h => h > 24)))
    return { error: 'Jedna z osób ma więcej niż 24 godziny w jednym dniu.' }
  const [people, month] = await Promise.all([
    allRows(
      db()
        .from('attendance_workers')
        .select('id, first_name, last_name, hourly_rate')
        .eq('company_id', companyId)
        .order('id'),
    ),
    db()
      .from('attendance_months')
      .select('id, rows, updated_at')
      .eq('company_id', companyId)
      .eq('period', period)
      .maybeSingle(),
  ])
  const e = people.error ?? month.error
  if (e) return { error: e.message }
  type Person = Pick<AgencyWorker, 'id' | 'first_name' | 'last_name'> & { hourly_rate: number }
  const byId = new Map(((people.data ?? []) as unknown as Person[]).map(p => [p.id, p]))
  if (rows.some(r => !byId.has(r.worker_id))) return { error: 'Jednej z osób nie ma już w Kadrach.' }
  const existing = ((month.data as { rows?: MonthRow[] } | null)?.rows ?? []) as MonthRow[]
  const replace = rows.flatMap(r => {
    const prev = existing.find(x => x.worker_id === r.worker_id)
    if (!prev?.hours) return []
    const same =
      prev.mode === 'exact' && r.hours.every((h, i) => (prev.days?.find(x => x.day === i + 1)?.hours ?? 0) === h)
    return same ? [] : [workerName(byId.get(r.worker_id)!)]
  })
  const rates = rows.flatMap(r => {
    const p = byId.get(r.worker_id)!
    return Number(p.hourly_rate) === r.rate ? [] : [{ name: workerName(p), hr: Number(p.hourly_rate), project: r.rate }]
  })
  if (replace.length && !confirmed) return { sent: 0, replace, rates }
  const merged = mergeIntoMonth(existing, rows)
  const saved = month.data
    ? await db()
        .from('attendance_months')
        .update({ rows: merged, updated_at: now() })
        .eq('id', month.data.id)
        .eq('updated_at', month.data.updated_at)
        .select('id')
        .maybeSingle()
    : await db()
        .from('attendance_months')
        .insert({ company_id: companyId, period, rows: merged, first_number: 1, created_by: userId })
        .select('id')
        .maybeSingle()
  if (saved.error || !saved.data) return { error: 'Listy obecności zmieniły się w międzyczasie. Spróbuj jeszcze raz.' }
  const { error: mark } = await db()
    .from('agency_timesheets')
    .update({ payroll_at: now() })
    .eq('company_id', companyId)
    .in(
      'id',
      sheets.map(s => s.id),
    )
  if (mark) return { error: mark.message }
  return { sent: rows.length, replace: [], rates }
}

/* ---------- faktura ---------- */

export async function invoicePrefill(companyId: string, ids: string[]): Promise<R<ModuleInvoice>> {
  if (!ids.length) return { error: 'Nie znaleziono godzin.' }
  const { data, error } = await db().from('agency_timesheets').select(COLS).eq('company_id', companyId).in('id', ids)
  if (error) return { error: error.message }
  const sheets = (data ?? []) as unknown as AgencySheet[]
  if (!sheets.length) return { error: 'Nie znaleziono godzin.' }
  if (sheets.some(s => s.status !== 'approved')) return { error: 'Najpierw zatwierdź godziny.' }
  const r = await agencyOrders(
    companyId,
    sheets.map(s => s.order_id),
  )
  if ('error' in r) return r
  const orders = new Map(r.orders.map(o => [o.id, o]))
  if (r.orders.some(o => o.service === 'own')) return { error: 'Własna praca nie ma faktury dla firmy.' }
  if (new Set(r.orders.map(clientKey)).size > 1)
    return { error: 'Zaznaczone godziny są dla różnych firm. Wybierz jedną firmę.' }
  const projects = [...new Set(r.orders.map(o => o.project_id).filter((x): x is string => !!x))]
  const [project, terms] = await Promise.all([
    projects.length
      ? db().from('projects').select('id, name, site_address').eq('company_id', companyId).in('id', projects)
      : null,
    projects.length === 1
      ? db().from('agency_project_terms').select('payment_days').eq('project_id', projects[0]).maybeSingle()
      : null,
  ])
  const names = new Map((project?.data ?? []).map(p => [p.id as string, p.name as string]))
  const days = (terms?.data as { payment_days: number | null } | null)?.payment_days
  const free = sheets.filter(s => !s.invoice_id)
  const first = r.orders[0]
  // Udostępnienie pracowników ma stawkę podstawową, chyba że firma jest zwolniona z VAT; na fakturze można ją zmienić
  const company = await db().from('companies').select('vat_payer').eq('id', companyId).maybeSingle()
  const vat = firmVat(company.data?.vat_payer)
  return {
    ids: free.map(s => s.id),
    calc_from: 'net',
    buyer: {
      name: first.client_name,
      nip: r.orders.find(o => o.client_nip)?.client_nip?.replace(/\D/g, '') ?? '',
      address: '',
      postal_code: '',
      city: '',
      email: first.email ?? '',
    },
    items: free.map(s => {
      const o = orders.get(s.order_id)!
      const where = names.get(o.project_id ?? '')
      const month = `${s.period.slice(5)}.${s.period.slice(0, 4)}`
      return invoiceItem(
        [`Praca tymczasowa: ${o.job}`, where, month].filter(Boolean).join(', ').slice(0, 300),
        'godz.',
        sheetTotal(s.rows),
        Number(s.rates?.client_rate ?? 0),
        vat,
      )
    }),
    notes: '',
    ...(days == null
      ? {}
      : { due_date: new Date(Date.parse(`${todayLocal()}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10) }),
    already_invoiced: sheets.length - free.length,
    project_id: projects.length === 1 ? projects[0] : undefined,
  }
}

export async function linkInvoice(companyId: string, invoiceId: string, ids: string[]): Promise<void> {
  const { error } = await db()
    .from('agency_timesheets')
    .update({ invoice_id: invoiceId })
    .eq('company_id', companyId)
    .in('id', ids)
    .eq('status', 'approved')
    .is('invoice_id', null)
  if (error) throw new Error(error.message)
}
