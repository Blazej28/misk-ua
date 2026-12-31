import { createServiceRoleClient } from '@/lib/supabase/server'
import {
  cleanNipDigits,
  COMMISSION_KINDS,
  homeNet,
  officeMonthSummary,
  officeRate,
  promoLastDay,
  warsawDate,
} from './core'
import {
  ensureOfficePromotion,
  getOfficeCommissionSettings,
  getOfficePromotion,
  must,
  officeClients,
  rootSourceOf,
  SOURCE_COLS,
  type SourceInvoice,
} from './server'
import { chunks, fetchAll, rowsIn } from '@/lib/supabase/fetch-all'
import { OC_HOME_CURRENCY } from './texts'
import { isCorrectionKind } from '@/lib/invoicing/kinds'

/**
 * Panel księgowej → karta „Twoja opłata za MiSK”: stawka biura (promocja albo docelowa), suma faktur biura dla klientów
 * w tym miesiącu, należna opłata i faktury MiSK za opłatę. Tylko dla Właściciela i Administratora firmy biura.
 */

type Db = ReturnType<typeof createServiceRoleClient>

export interface OfficeFeeInvoice {
  id: string
  number: string | null
  kind: string
  issueDate: string | null
  dueDate: string | null
  net: number
  gross: number
  status: string
  paymentStatus: string
  link: string | null
}

export interface OfficeFee {
  companyId: string
  name: string
  /** Stawka na dziś (% netto faktury biura). */
  pct: number
  /** Stawka docelowa (po promocji). */
  targetPct: number
  /** Promocja: stawka i ostatni dzień promocji (RRRR-MM-DD) albo null. */
  promo: { pct: number; lastDay: string; active: boolean } | null
  /** Czy MiSK już nalicza opłatę temu biuru (włączone w superadminie i po dacie startu). */
  charging: boolean
  startDate: string
  /** Opłata włączona, ale liczy się dopiero od przyszłej daty startDate. */
  startsLater: boolean
  month: string
  /** Suma netto faktur biura dla klientów prowadzonych w MiSK w tym miesiącu. */
  invoiced: number
  invoiceCount: number
  /** Faktury w walucie obcej bez kursu – opłata za nie jeszcze nie jest policzona. */
  missingRate: number
  /** Opłata od faktur z tego miesiąca: kwoty z rejestru opłat, a dla jeszcze nienaliczonych szacunek według zasad. */
  charged: number
  /** Uznania: o ile korekty z tego miesiąca zmniejszają opłatę. */
  credited: number
  /** charged − credited; ujemna = na korzyść biura. */
  due: number
  currency: string
  invoices: OfficeFeeInvoice[]
}

/** Firmy biura, w których osoba jest Właścicielem albo Administratorem. */
async function officeCompaniesOf(db: Db, userId: string) {
  const [{ data: cu }, { data: user }] = await Promise.all([
    db
      .from('company_users')
      .select('company_id, role, companies!inner(id, name, created_at, deleted_at, is_demo)')
      .eq('user_id', userId)
      .in('role', ['company_owner', 'company_admin', 'accountant', 'accountant_admin'])
      .is('companies.deleted_at', null),
    db.from('users').select('role').eq('id', userId).maybeSingle(),
  ])
  type Row = {
    company_id: string
    role: string
    companies: { id: string; name: string; created_at: string | null; is_demo: boolean | null }
  }
  const all = ((cu ?? []) as unknown as Row[]).filter(r => r.companies && !r.companies.is_demo)
  // Firma, w której ta sama osoba jest też Księgową, to klient dodany ręcznie – nie biuro z własną opłatą
  const served = new Set(all.filter(r => r.role.startsWith('accountant')).map(r => String(r.company_id)))
  const rows = all.filter(r => !r.role.startsWith('accountant'))
  if (!rows.length) return []
  const ids = rows.map(r => String(r.company_id))
  const { data: listed, error } = await rowsIn(
    ids,
    part => db.from('office_commission_offices').select('company_id, status').in('company_id', part),
    { key: 'company_id' },
  )
  if (error) throw new Error(error.message)
  const statusOf = new Map((listed ?? []).map(r => [String(r.company_id), String(r.status ?? 'pending')]))
  const isListed = new Set(statusOf.keys())
  const isOfficeAccount = user?.role === 'accountant_admin'
  const out: { id: string; name: string; createdAt: string | null }[] = []
  for (const r of rows) {
    const id = String(r.company_id)
    if (out.some(o => o.id === id)) continue
    // Firma z własną księgową albo „nie biuro” (weryfikacja MiSK) – to klient, bez opłaty biura
    const st = statusOf.get(id)
    if (st === 'own_accountant' || st === 'rejected') continue
    if (!isListed.has(id) && served.has(id)) continue
    const office =
      isListed.has(id) || (isOfficeAccount && r.role === 'company_owner') || (await officeClients(db, id)).size > 0
    if (office) out.push({ id, name: String(r.companies.name ?? ''), createdAt: r.companies.created_at })
  }
  return out.slice(0, 5)
}

/** Zapisy rejestru opłat dla faktur biura: done – opłata naliczona (albo świadomie 0 zł). */
async function ledgerOf(db: Db, ids: string[]) {
  const out = new Map<string, { done: boolean; amount: number; baseNet: number; pct: number }>()
  for (const part of chunks(ids)) {
    const rows = await must(
      db
        .from('office_commissions')
        .select('source_invoice_id, amount, base_net, pct, status')
        .eq('reason', 'invoice')
        .in('source_invoice_id', part),
    )
    for (const r of rows ?? [])
      out.set(String(r.source_invoice_id), {
        done: r.status === 'issued' || r.status === 'skipped',
        amount: Number(r.amount),
        baseNet: Number(r.base_net),
        pct: Number(r.pct),
      })
  }
  return out
}

export async function officeFeeForUser(userId: string, nowMs = Date.now()): Promise<OfficeFee[]> {
  const db = createServiceRoleClient()
  const offices = await officeCompaniesOf(db, userId)
  if (!offices.length) return []
  const settings = await getOfficeCommissionSettings(db, true)
  const today = warsawDate(nowMs)
  const month = today.slice(0, 7)
  const result: OfficeFee[] = []
  for (const o of offices) {
    const [row, existingPromo, clients] = await Promise.all([
      must(db.from('office_commission_offices').select('enabled, pct, status').eq('company_id', o.id).maybeSingle()),
      getOfficePromotion(db, o.id, true),
      officeClients(db, o.id),
    ])
    const promo =
      existingPromo ?? (o.createdAt ? await ensureOfficePromotion(db, o.id, Date.parse(o.createdAt), settings) : null)
    const officePct = row?.pct === null || row?.pct === undefined ? null : Number(row.pct)
    const rateOn = (d: string) => officeRate({ issueDate: d, officePct, promo, defaultPct: settings.pct })
    const now = rateOn(today)
    // Opłata liczy się tylko dla biura zweryfikowanego przez MiSK (status 'verified', migracja 433)
    const officeOn = row?.enabled === true && row?.status === 'verified'
    const charging = settings.enabled && officeOn && today >= settings.startDate

    // Faktury biura w tym miesiącu: dla klientów prowadzonych w MiSK albo już z naliczoną opłatą (klient mógł odejść)
    const invs = await fetchAll<SourceInvoice>((from, to) =>
      db
        .from('sales_invoices')
        .select(SOURCE_COLS)
        .eq('company_id', o.id)
        .in('kind', COMMISSION_KINDS)
        .neq('status', 'draft')
        .gte('issue_date', `${month}-01`)
        .lte('issue_date', today)
        .order('issue_date')
        .order('id')
        .range(from, to),
    )
    const ledger = await ledgerOf(
      db,
      invs.map(i => String(i.id)),
    )
    const mine = invs.filter(i => ledger.has(String(i.id)) || clients.has(cleanNipDigits(i.buyer_nip)))
    const lines: Parameters<typeof officeMonthSummary>[0] = []
    for (const i of mine) {
      const entry = ledger.get(String(i.id))
      const line = { baseNet: homeNet(i, OC_HOME_CURRENCY), pct: 0, cancelled: i.status === 'cancelled' }
      // Rejestr opłat jest podstawą: kwota i stawka z chwili naliczenia, nie z dzisiejszych ustawień
      if (entry?.done) lines.push({ ...line, amount: entry.amount, baseNet: entry.baseNet })
      else if (entry && Number.isFinite(line.baseNet)) lines.push({ ...line, pct: entry.pct })
      else lines.push({ ...line, pct: charging && !line.cancelled ? await estimatePct(i) : 0 })
    }
    const sum = officeMonthSummary(lines)

    /** Stawka faktury jeszcze nienaliczonej; korekta – jak faktura pierwotna; sprzed startu opłaty – 0. */
    async function estimatePct(i: SourceInvoice): Promise<number> {
      const root = isCorrectionKind(i.kind) ? await rootSourceOf(db, i) : i
      if (!root) return 0
      const charged = root === i ? null : (await ledgerOf(db, [String(root.id)])).get(String(root.id))
      if (charged) return charged.pct
      const issue = String(root.issue_date ?? '')
      return issue < settings.startDate ? 0 : rateOn(issue).pct
    }

    // Faktury MiSK za opłatę (i korekty)
    const { data: comm } = await db
      .from('office_commissions')
      .select('commission_invoice_id')
      .eq('office_company_id', o.id)
      .not('commission_invoice_id', 'is', null)
      .order('created_at', { ascending: false })
      .limit(200)
    const invIds = [...new Set((comm ?? []).map(c => String(c.commission_invoice_id)))].slice(0, 50)
    const { data: mi } = invIds.length
      ? await db
          .from('sales_invoices')
          .select('id, number, kind, issue_date, due_date, net_total, gross_total, status, payment_status, share_token')
          .in('id', invIds)
          .neq('status', 'draft')
          .order('issue_date', { ascending: false })
      : { data: [] as Record<string, unknown>[] }

    result.push({
      companyId: o.id,
      name: o.name,
      pct: now.pct,
      targetPct: promo ? Number(promo.target_pct) : (officePct ?? settings.pct),
      promo: promo
        ? { pct: Number(promo.promo_pct), lastDay: promoLastDay(promo), active: officePct === null && now.promo }
        : null,
      charging,
      startDate: settings.startDate,
      startsLater: settings.enabled && today < settings.startDate,
      month,
      invoiced: sum.invoiced,
      invoiceCount: sum.count,
      missingRate: sum.missingRate,
      charged: sum.charged,
      credited: sum.credited,
      due: sum.due,
      currency: OC_HOME_CURRENCY,
      invoices: (mi ?? []).map(r => ({
        id: String(r.id),
        number: (r.number as string | null) ?? null,
        kind: String(r.kind),
        issueDate: (r.issue_date as string | null) ?? null,
        dueDate: (r.due_date as string | null) ?? null,
        net: Number(r.net_total) || 0,
        gross: Number(r.gross_total) || 0,
        status: String(r.status),
        paymentStatus: String(r.payment_status ?? ''),
        link: r.share_token ? `/f/${r.share_token}` : null,
      })),
    })
  }
  return result
}
