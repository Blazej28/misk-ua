import { createServiceRoleClient } from '@/lib/supabase/server'
import { billingCompany } from '@/lib/billing/seller'
import { buildInvoice, issueInvoice, LOCKED_KSEF_STATUSES, saveItems, sellerSnapshot, type InvoiceInput } from '@/lib/invoicing/invoice-service'
import {
  cleanNipDigits,
  COMMISSION_KINDS,
  commissionPlan,
  correctionLines,
  homeNet,
  parseOfficeCommissionSettings,
  round2,
  DEFAULT_OFFICE_COMMISSION,
  type OfficeCommissionSettings,
} from './core'
import { OC_DEFAULT_VAT, OC_HOME_CURRENCY, OC_TEXTS, OC_UNIT } from './texts'

/**
 * Prowizja MiSK od faktur biur (tabele office_commission_offices, office_commissions; migracja 224).
 * Wywołania: po wystawieniu faktury (issueInvoice), po anulowaniu (trasa cancel), codzienny cron (zaległe i ponowienia).
 */

export const OC_SETTINGS_KEY = 'office_commission'
const OFFICE_ROLES = ['company_owner', 'company_admin']
const CLIENT_ROLES = ['accountant']

type Db = ReturnType<typeof createServiceRoleClient>
const DEFAULTS: OfficeCommissionSettings = { ...DEFAULT_OFFICE_COMMISSION, vatRate: OC_DEFAULT_VAT }

const todayWarsaw = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw' }).format(new Date())
const addDays = (d: string, n: number) => {
  const x = new Date(d + 'T12:00:00Z')
  x.setUTCDate(x.getUTCDate() + n)
  return x.toISOString().slice(0, 10)
}

export async function getOfficeCommissionSettings(db: Db = createServiceRoleClient()) {
  const { data } = await db.from('system_settings').select('value').eq('key', OC_SETTINGS_KEY).maybeSingle()
  return parseOfficeCommissionSettings(data?.value ?? null, DEFAULTS)
}

export async function saveOfficeCommissionSettings(s: OfficeCommissionSettings) {
  const { error } = await createServiceRoleClient()
    .from('system_settings')
    .upsert({ key: OC_SETTINGS_KEY, value: JSON.stringify(s), updated_at: new Date().toISOString() }, { onConflict: 'key' })
  return error?.message ?? null
}

/** Klienci biura w aplikacji: firmy, w których Właściciel/Administrator biura ma rolę księgowej (bez samego biura). */
export async function officeClients(db: Db, officeId: string) {
  const { data: staff } = await db.from('company_users').select('user_id').eq('company_id', officeId).in('role', OFFICE_ROLES)
  const userIds = [...new Set((staff ?? []).map(s => String(s.user_id)))]
  if (!userIds.length) return new Map<string, { id: string; name: string }>()
  const { data: cu } = await db.from('company_users').select('company_id').in('user_id', userIds).in('role', CLIENT_ROLES)
  const ids = [...new Set((cu ?? []).map(r => String(r.company_id)))].filter(id => id !== officeId)
  const out = new Map<string, { id: string; name: string }>()
  if (!ids.length) return out
  const { data: comps } = await db.from('companies').select('id, name, nip, deleted_at').in('id', ids)
  for (const c of comps ?? []) {
    const nip = cleanNipDigits(c.nip)
    if (nip && !c.deleted_at && !out.has(nip)) out.set(nip, { id: String(c.id), name: String(c.name ?? '') })
  }
  return out
}

interface SourceInvoice {
  id: string
  company_id: string
  kind: string
  status: string
  number: string | null
  issue_date: string | null
  net_total: number | string | null
  currency: string | null
  exchange_rate: number | string | null
  buyer_nip: string | null
  buyer_name: string | null
  corrected_invoice_id: string | null
}

interface CommissionRow {
  id: string
  office_company_id: string
  source_invoice_id: string
  amount: number | string
  commission_invoice_id: string | null
  corrects_commission_id: string | null
  reason: string
  status: string
}

const SOURCE_COLS = 'id, company_id, kind, status, number, issue_date, net_total, currency, exchange_rate, buyer_nip, buyer_name, corrected_invoice_id'

/** Bieżąca kwota prowizji na fakturze prowizyjnej: pierwotna plus wszystkie wystawione korekty. */
async function currentAmount(db: Db, rootId: string) {
  const { data } = await db
    .from('office_commissions')
    .select('amount, status')
    .or(`id.eq.${rootId},corrects_commission_id.eq.${rootId}`)
  return round2((data ?? []).filter(r => r.status === 'issued').reduce((s, r) => s + Number(r.amount), 0))
}

/** Pozycja i dane nabywcy (biura) na fakturze prowizyjnej. */
async function officeBuyer(officeId: string) {
  const s = await sellerSnapshot(officeId)
  return {
    buyer_id_type: 'NIP' as const,
    buyer_nip: s.nip || null,
    buyer_name: s.name,
    buyer_address: s.address,
    buyer_postal_code: s.postal_code,
    buyer_city: s.city,
    buyer_country: s.country || 'PL',
    buyer_email: s.email,
  }
}

/** Wystawia fakturę MiSK (VAT albo korektę) i zapisuje wynik w wierszu prowizji. */
async function issueCommissionInvoice(
  db: Db,
  rowId: string,
  sellerId: string,
  officeId: string,
  vatRate: string,
  items: InvoiceInput['items'],
  extra: Partial<InvoiceInput> = {},
) {
  const today = todayWarsaw()
  const input: InvoiceInput = {
    company_id: sellerId,
    kind: 'VAT',
    issue_date: today,
    sale_date: today,
    due_date: addDays(today, 14),
    payment_method: 'transfer',
    payment_status: 'unpaid',
    currency: OC_HOME_CURRENCY,
    calc_from: 'net',
    notes: OC_TEXTS.notes,
    ...(await officeBuyer(officeId)),
    ...extra,
    items: items.map(i => ({ ...i, vat_rate: i.vat_rate || vatRate })),
  }
  const built = buildInvoice(input, true)
  const fail = async (msg: string, invoiceId: string | null = null, status = 'error') => {
    await db.from('office_commissions').update({ status, error: msg.slice(0, 500), commission_invoice_id: invoiceId, updated_at: new Date().toISOString() }).eq('id', rowId)
    return { error: msg }
  }
  if ('errors' in built) return fail(built.errors.join('; '))
  const { data: created, error } = await db
    .from('sales_invoices')
    .insert({ ...built.row, status: 'draft', created_by: 'office-commission' })
    .select('id')
    .single()
  if (error) return fail(error.message)
  const itemsErr = await saveItems(created.id, built.items)
  if (itemsErr) {
    await db.from('sales_invoices').delete().eq('id', created.id)
    return fail(itemsErr)
  }
  const r = await issueInvoice(created.id, 'office-commission')
  if ('error' in r) return fail(`Utworzono szkic, nie wystawiono: ${r.error}`, String(created.id), 'draft')
  await db.from('office_commissions').update({ status: 'issued', error: null, commission_invoice_id: created.id, updated_at: new Date().toISOString() }).eq('id', rowId)
  return { invoiceId: String(created.id), number: r.number }
}

const line = (name: string, amount: number, vatRate: string, isBefore = false) => ({
  name,
  unit: OC_UNIT,
  quantity: 1,
  unit_price: amount,
  vat_rate: vatRate,
  is_before: isBefore,
})

/** Korekta faktury prowizyjnej (KOR) albo jej anulowanie, gdy nie poszła jeszcze do KSeF i nie ma korekt. */
async function correctCommission(
  db: Db,
  rowId: string,
  root: CommissionRow,
  sellerId: string,
  vatRate: string,
  delta: number,
  sourceNumber: string,
  allowCancel: boolean,
) {
  if (!root.commission_invoice_id) return { error: 'Brak faktury prowizyjnej do korekty' }
  const current = await currentAmount(db, root.id)
  const { before, after } = correctionLines(current, delta)
  if (before === after) {
    await db.from('office_commissions').update({ status: 'skipped', amount: 0, updated_at: new Date().toISOString() }).eq('id', rowId)
    return {}
  }
  const { data: target } = await db.from('sales_invoices').select('id, number, ksef_status, status').eq('id', root.commission_invoice_id).maybeSingle()
  if (!target) return { error: 'Nie znaleziono faktury prowizyjnej' }
  const { count: corrections } = await db
    .from('office_commissions')
    .select('id', { count: 'exact', head: true })
    .eq('corrects_commission_id', root.id)
    .eq('status', 'issued')
  await db.from('office_commissions').update({ amount: round2(after - before), updated_at: new Date().toISOString() }).eq('id', rowId)
  // Anulowanie faktury biura: faktura prowizyjna jeszcze poza KSeF i bez korekt – anulujemy ją zamiast korygować
  if (allowCancel && after === 0 && !LOCKED_KSEF_STATUSES.includes(String(target.ksef_status ?? '')) && !corrections) {
    await db.from('sales_invoices').update({ status: 'cancelled', updated_at: new Date().toISOString() }).eq('id', target.id)
    await import('@/lib/invoicing/misk-delivery').then(m => m.withdrawSalesInvoiceQuietly(target.id)).catch(() => {})
    await db.from('office_commissions').update({ status: 'issued', error: null, commission_invoice_id: target.id, updated_at: new Date().toISOString() }).eq('id', rowId)
    return { cancelled: String(target.id) }
  }
  const name = OC_TEXTS.correctionLine(String(target.number ?? ''))
  return issueCommissionInvoice(db, rowId, sellerId, root.office_company_id, vatRate, [line(name, before, vatRate, true), line(name, after, vatRate)], {
    kind: 'KOR',
    corrected_invoice_id: String(target.id),
    correction_type: 'amount',
    correction_reason: OC_TEXTS.correctionReason(sourceNumber),
  })
}

/**
 * Prowizja od jednej faktury biura (po wystawieniu). Nic nie robi, gdy program jest wyłączony, biuro nie jest
 * objęte prowizją, nabywca nie jest klientem biura w aplikacji albo prowizja już jest naliczona.
 */
export async function processOfficeInvoice(invoiceId: string, opts: { retry?: boolean } = {}): Promise<{ status: string; error?: string }> {
  const db = createServiceRoleClient()
  const settings = await getOfficeCommissionSettings(db)
  if (!settings.enabled) return { status: 'disabled' }
  const { data: invData } = await db.from('sales_invoices').select(SOURCE_COLS).eq('id', invoiceId).maybeSingle()
  const inv = invData as SourceInvoice | null
  if (!inv || !COMMISSION_KINDS.includes(inv.kind) || inv.status === 'draft' || inv.status === 'cancelled') return { status: 'not_applicable' }
  if (String(inv.issue_date ?? '') < settings.startDate) return { status: 'before_start' }
  const seller = await billingCompany()
  if (!seller || String(seller.id) === String(inv.company_id)) return { status: 'not_applicable' }
  const { data: office } = await db.from('office_commission_offices').select('company_id, enabled, pct').eq('company_id', inv.company_id).maybeSingle()
  if (!office?.enabled) return { status: 'office_off' }
  const client = (await officeClients(db, String(inv.company_id))).get(cleanNipDigits(inv.buyer_nip))
  if (!client) return { status: 'not_client' }

  const { data: existing } = await db.from('office_commissions').select('id, status').eq('source_invoice_id', inv.id).eq('reason', 'invoice').maybeSingle()
  if (existing) {
    if (!(opts.retry && existing.status === 'error')) return { status: 'exists' }
    await db.from('office_commissions').delete().eq('id', existing.id)
  }

  const pct = office.pct === null || office.pct === undefined ? settings.pct : Number(office.pct)
  const base = homeNet(inv, OC_HOME_CURRENCY)
  const plan = commissionPlan({ kind: inv.kind, status: inv.status, baseNet: base, pct })
  if (!plan) return { status: 'zero' }

  // Korekta faktury biura: korygujemy fakturę prowizyjną od faktury pierwotnej
  let root: CommissionRow | null = null
  if (inv.kind === 'KOR' && inv.corrected_invoice_id) {
    const { data } = await db.from('office_commissions').select('*').eq('source_invoice_id', inv.corrected_invoice_id).eq('reason', 'invoice').maybeSingle()
    const r = data as CommissionRow | null
    root = r ? (r.corrects_commission_id ? ((await db.from('office_commissions').select('*').eq('id', r.corrects_commission_id).maybeSingle()).data as CommissionRow | null) : r) : null
    if (root && root.status !== 'issued') root = null
  }
  if (plan.delta < 0 && !root) return { status: 'no_commission_to_correct' }

  const { data: row, error } = await db
    .from('office_commissions')
    .insert({
      office_company_id: inv.company_id,
      client_company_id: client.id,
      source_invoice_id: inv.id,
      source_number: inv.number,
      base_net: Number.isFinite(base) ? base : 0,
      pct,
      amount: plan.delta,
      currency: OC_HOME_CURRENCY,
      corrects_commission_id: root?.id ?? null,
      reason: 'invoice',
      status: 'pending',
    })
    .select('id')
    .single()
  if (error) return { status: /duplicate|unique/i.test(error.message) ? 'exists' : 'error', error: error.message }

  const res = root
    ? await correctCommission(db, String(row.id), root, String(seller.id), settings.vatRate, plan.delta, String(inv.number ?? ''), false)
    : await issueCommissionInvoice(db, String(row.id), String(seller.id), String(inv.company_id), settings.vatRate, [
        line(OC_TEXTS.line(pct, String(inv.number ?? ''), client.name), plan.delta, settings.vatRate),
      ])
  return 'error' in res && res.error ? { status: 'error', error: res.error } : { status: 'issued' }
}

/** Anulowana faktura biura: prowizja wraca (anulowanie albo korekta faktury prowizyjnej do zera). */
export async function processOfficeCancellation(invoiceId: string): Promise<{ status: string; error?: string }> {
  const db = createServiceRoleClient()
  const { data: inv } = await db.from('sales_invoices').select('id, status, number').eq('id', invoiceId).maybeSingle()
  if (!inv || inv.status !== 'cancelled') return { status: 'not_cancelled' }
  const { data: rows } = await db.from('office_commissions').select('*').eq('source_invoice_id', invoiceId)
  const orig = ((rows ?? []) as CommissionRow[]).find(r => r.reason === 'invoice' && r.status === 'issued')
  if (!orig || (rows ?? []).some(r => r.reason === 'cancel')) return { status: 'nothing' }
  const root = orig.corrects_commission_id
    ? ((await db.from('office_commissions').select('*').eq('id', orig.corrects_commission_id).maybeSingle()).data as CommissionRow | null)
    : orig
  if (!root) return { status: 'nothing' }
  const seller = await billingCompany()
  if (!seller) return { status: 'error', error: 'Brak firmy wystawiającej faktury MiSK' }
  const settings = await getOfficeCommissionSettings(db)
  const delta = -Number(orig.amount)
  const { data: row, error } = await db
    .from('office_commissions')
    .insert({
      office_company_id: orig.office_company_id,
      source_invoice_id: invoiceId,
      source_number: inv.number,
      base_net: 0,
      pct: 0,
      amount: delta,
      currency: OC_HOME_CURRENCY,
      corrects_commission_id: root.id,
      reason: 'cancel',
      status: 'pending',
    })
    .select('id')
    .single()
  if (error) return { status: 'error', error: error.message }
  const res = await correctCommission(db, String(row.id), root, String(seller.id), settings.vatRate, delta, String(inv.number ?? ''), root.id === orig.id)
  return 'error' in res && res.error ? { status: 'error', error: res.error } : { status: 'issued' }
}

/** Cron: faktury biur bez prowizji (np. wystawione przy błędzie), ponowienie błędów, anulowane faktury. */
export async function syncOfficeCommissions(deadline = Date.now() + 20_000) {
  const db = createServiceRoleClient()
  const settings = await getOfficeCommissionSettings(db)
  if (!settings.enabled) return { processed: 0, cancelled: 0 }
  const { data: offices } = await db.from('office_commission_offices').select('company_id').eq('enabled', true)
  let processed = 0
  let cancelled = 0
  for (const o of offices ?? []) {
    if (Date.now() > deadline) break
    const { data: invs } = await db
      .from('sales_invoices')
      .select('id, status')
      .eq('company_id', o.company_id)
      .in('kind', COMMISSION_KINDS)
      .neq('status', 'draft')
      .gte('issue_date', settings.startDate)
      .order('issue_date', { ascending: true })
      .limit(1000)
    const ids = (invs ?? []).map(i => String(i.id))
    if (!ids.length) continue
    const { data: rows } = await db.from('office_commissions').select('source_invoice_id, reason, status').in('source_invoice_id', ids)
    const have = new Map((rows ?? []).map(r => [`${r.source_invoice_id}:${r.reason}`, String(r.status)]))
    for (const inv of invs ?? []) {
      if (Date.now() > deadline) break
      const st = have.get(`${inv.id}:invoice`)
      if (inv.status === 'cancelled') {
        if (st === 'issued' && !have.has(`${inv.id}:cancel`)) {
          await processOfficeCancellation(String(inv.id))
          cancelled++
        }
      } else if (!st || st === 'error') {
        const r = await processOfficeInvoice(String(inv.id), { retry: true })
        if (r.status === 'issued' || r.status === 'error') processed++
      }
    }
  }
  return { processed, cancelled }
}

/** Panel superadmina: biura (włączone i kandydaci), ostatnie prowizje. */
export async function officeCommissionOverview() {
  const db = createServiceRoleClient()
  const [settings, { data: offRows }, { data: rows }, { data: officeUsers }] = await Promise.all([
    getOfficeCommissionSettings(db),
    db.from('office_commission_offices').select('*'),
    db.from('office_commissions').select('*').order('created_at', { ascending: false }).limit(300),
    db.from('users').select('id').eq('role', 'accountant_admin'),
  ])
  // Kandydaci: firmy, których Właścicielem jest konto biura (Administrator biura)
  const ownerIds = (officeUsers ?? []).map(u => String(u.id))
  const { data: ownedCu } = ownerIds.length
    ? await db.from('company_users').select('company_id').in('user_id', ownerIds).eq('role', 'company_owner')
    : { data: [] as { company_id: string }[] }
  const companyIds = new Set<string>([...(offRows ?? []).map(r => String(r.company_id)), ...(ownedCu ?? []).map(r => String(r.company_id))])
  for (const r of rows ?? []) {
    companyIds.add(String(r.office_company_id))
    if (r.client_company_id) companyIds.add(String(r.client_company_id))
  }
  const invIds = (rows ?? []).map(r => r.commission_invoice_id).filter(Boolean) as string[]
  const [{ data: comps }, { data: invs }] = await Promise.all([
    companyIds.size ? db.from('companies').select('id, name, nip, deleted_at, is_demo').in('id', [...companyIds]) : Promise.resolve({ data: [] as { id: string; name: string; nip: string | null; deleted_at: string | null; is_demo: boolean | null }[] }),
    invIds.length ? db.from('sales_invoices').select('id, number, kind, status').in('id', invIds) : Promise.resolve({ data: [] as { id: string; number: string | null; kind: string; status: string }[] }),
  ])
  const comp = new Map((comps ?? []).map(c => [String(c.id), c]))
  const inv = new Map((invs ?? []).map(i => [String(i.id), i]))
  const offMap = new Map((offRows ?? []).map(r => [String(r.company_id), r]))
  const month = todayWarsaw().slice(0, 7)
  const totals = new Map<string, { month: number; total: number }>()
  for (const r of rows ?? []) {
    if (r.status !== 'issued') continue
    const t = totals.get(String(r.office_company_id)) ?? { month: 0, total: 0 }
    t.total += Number(r.amount)
    if (String(r.created_at).slice(0, 7) === month) t.month += Number(r.amount)
    totals.set(String(r.office_company_id), t)
  }
  const offices = await Promise.all(
    [...new Set([...offMap.keys(), ...(ownedCu ?? []).map(r => String(r.company_id))])]
      .filter(id => {
        const c = comp.get(id)
        return c && !c.deleted_at && !c.is_demo
      })
      .map(async id => {
        const c = comp.get(id)!
        const o = offMap.get(id)
        return {
          companyId: id,
          name: String(c.name ?? ''),
          nip: (c.nip as string | null) ?? null,
          enabled: o?.enabled === true,
          pct: o?.pct === null || o?.pct === undefined ? null : Number(o.pct),
          clients: (await officeClients(db, id)).size,
          month: round2(totals.get(id)?.month ?? 0),
          total: round2(totals.get(id)?.total ?? 0),
        }
      }),
  )
  return {
    settings,
    offices: offices.sort((a, b) => Number(b.enabled) - Number(a.enabled) || a.name.localeCompare(b.name)),
    commissions: (rows ?? []).map(r => ({
      id: String(r.id),
      createdAt: String(r.created_at),
      office: comp.get(String(r.office_company_id))?.name ?? '—',
      client: r.client_company_id ? comp.get(String(r.client_company_id))?.name ?? '—' : null,
      sourceNumber: (r.source_number as string | null) ?? null,
      reason: String(r.reason),
      baseNet: Number(r.base_net),
      pct: Number(r.pct),
      amount: Number(r.amount),
      currency: String(r.currency),
      invoice: r.commission_invoice_id ? inv.get(String(r.commission_invoice_id)) ?? null : null,
      invoiceId: (r.commission_invoice_id as string | null) ?? null,
      status: String(r.status),
      error: (r.error as string | null) ?? null,
    })),
  }
}

/** Włączenie / wyłączenie biura i jego procent; biuro po id albo NIP-ie. */
export async function adminSetOffice(input: { companyId?: string; nip?: string; enabled?: boolean; pct?: number | null; note?: string | null }) {
  const db = createServiceRoleClient()
  let companyId = input.companyId ?? null
  if (!companyId && input.nip) {
    const { data } = await db.from('companies').select('id, deleted_at, is_demo').eq('nip', cleanNipDigits(input.nip))
    companyId = (data ?? []).find(c => !c.deleted_at && !c.is_demo)?.id ?? null
    if (!companyId) return 'Nie znaleziono firmy o tym numerze'
  }
  if (!companyId) return 'Brak firmy'
  const seller = await billingCompany()
  if (seller && String(seller.id) === companyId) return 'Firma wystawiająca faktury MiSK nie może być biurem z prowizją'
  const row: Record<string, unknown> = { company_id: companyId, updated_at: new Date().toISOString() }
  if (input.enabled !== undefined) row.enabled = input.enabled
  if (input.pct !== undefined) row.pct = input.pct
  if (input.note !== undefined) row.note = input.note
  const { error } = await db.from('office_commission_offices').upsert(row, { onConflict: 'company_id' })
  return error?.message ?? null
}

/**
 * Kontrola dla superadmina: klienci biur objętych prowizją, u których biuro w danym miesiącu pracowało
 * (dokumenty klienta w aplikacji), a nie wystawiło im faktury – bez faktury nie ma prowizji MiSK.
 * Za miesiąc M liczy się faktura biura wystawiona od 1. dnia M do końca M+1 (biura fakturują zwykle w kolejnym miesiącu).
 */
export async function officeClientsWithoutInvoice(month?: string) {
  const db = createServiceRoleClient()
  const now = todayWarsaw()
  const prev = addDays(now.slice(0, 7) + '-01', -1).slice(0, 7)
  const m = month && /^\d{4}-\d{2}$/.test(month) ? month : prev
  const from = m + '-01'
  const monthStart = (d: string) => d.slice(0, 7) + '-01'
  const nextStart = monthStart(addDays(from, 31))
  const to = addDays(nextStart, -1)
  const windowEnd = addDays(monthStart(addDays(nextStart, 31)), -1)
  const { data: offices } = await db.from('office_commission_offices').select('company_id').eq('enabled', true)
  const officeIds = (offices ?? []).map(o => String(o.company_id))
  const { data: names } = officeIds.length
    ? await db.from('companies').select('id, name').in('id', officeIds)
    : { data: [] as { id: string; name: string }[] }
  const officeName = new Map((names ?? []).map(c => [String(c.id), String(c.name ?? '')]))
  const rows: {
    officeId: string
    office: string
    clientId: string
    client: string
    nip: string
    documents: number
    lastInvoice: { number: string | null; date: string | null } | null
  }[] = []
  for (const officeId of officeIds) {
    const clients = await officeClients(db, officeId)
    if (!clients.size) continue
    const { data: invs } = await db
      .from('sales_invoices')
      .select('number, issue_date, buyer_nip, status, kind')
      .eq('company_id', officeId)
      .neq('status', 'draft')
      .neq('status', 'cancelled')
      .lte('issue_date', windowEnd)
      .order('issue_date', { ascending: false })
      .limit(5000)
    const invoiced = new Set<string>()
    const last = new Map<string, { number: string | null; date: string | null }>()
    for (const i of invs ?? []) {
      if (!COMMISSION_KINDS.includes(String(i.kind).toUpperCase())) continue
      const nip = cleanNipDigits(i.buyer_nip)
      if (!nip) continue
      if (!last.has(nip)) last.set(nip, { number: (i.number as string | null) ?? null, date: (i.issue_date as string | null) ?? null })
      if (i.issue_date && String(i.issue_date) >= from && String(i.kind).toUpperCase() !== 'KOR') invoiced.add(nip)
    }
    const missing = [...clients.entries()].filter(([nip]) => !invoiced.has(nip))
    if (!missing.length) continue
    const { data: counters } = await db.rpc('office_document_counters', {
      company_ids: missing.map(([, c]) => c.id),
      d_from: from,
      d_to: to,
    })
    const docs = new Map<string, number>()
    for (const c of (counters ?? []) as { company_id: string; n: number }[]) {
      docs.set(String(c.company_id), (docs.get(String(c.company_id)) ?? 0) + Number(c.n ?? 0))
    }
    for (const [nip, c] of missing) {
      rows.push({
        officeId,
        office: officeName.get(officeId) ?? '—',
        clientId: c.id,
        client: c.name,
        nip,
        documents: docs.get(c.id) ?? 0,
        lastInvoice: last.get(nip) ?? null,
      })
    }
  }
  rows.sort((a, b) => b.documents - a.documents || a.office.localeCompare(b.office) || a.client.localeCompare(b.client))
  return { month: m, from, to, invoiceWindowEnd: windowEnd, rows }
}
