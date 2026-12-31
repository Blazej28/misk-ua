import { createServiceRoleClient } from '@/lib/supabase/server'
import { billingCompany } from '@/lib/billing/seller'
import { safeErrorText } from '@/lib/security/safe-error'
import { cleanNipDigits } from './core'
import { OUTSIDE_FROM_DEFAULT, outsideAccountingMatch } from './outside'

/**
 * Usługi księgowe fakturowane poza MiSK (tabela misk_outside_accounting_invoices, migracja 434).
 * Przegląd: codzienny cron (zakupy dodane w ostatnich dniach) i przycisk „Sprawdź teraz” w superadminie (wszystko od
 * 17.12.2026). Zapisuje tylko faktury zakupu firm w MiSK, które nie przyszły z programu (brak misk_sales_invoice_id).
 */

type Db = ReturnType<typeof createServiceRoleClient>

const PAGE = 200
const COLS =
  'id, company_id, subject_type, misk_sales_invoice_id, issue_date, seller_nip, seller_name, invoice_number, net_pln, net_amount, ai_description, notes, xml_content'

export async function scanOutsideAccountingInvoices(
  opts: { sinceDays?: number; deadline?: number; from?: string } = {},
): Promise<{ checked: number; found: number; error?: string }> {
  const db = createServiceRoleClient()
  const from = opts.from ?? OUTSIDE_FROM_DEFAULT
  const deadline = opts.deadline ?? Date.now() + 20_000
  const since = opts.sinceDays ? new Date(Date.now() - opts.sinceDays * 86_400_000).toISOString() : null
  try {
    const [seller, { data: offices }, { data: demo }] = await Promise.all([
      billingCompany(),
      db.from('office_commission_offices').select('company_id'),
      db.from('companies').select('id').eq('is_demo', true).limit(1000),
    ])
    const demoIds = new Set((demo ?? []).map(d => String(d.id)))
    const officeIds = (offices ?? []).map(o => String(o.company_id))
    const { data: officeComps } = officeIds.length
      ? await db.from('companies').select('id, nip').in('id', officeIds)
      : { data: [] as { id: string; nip: string | null }[] }
    const officeByNip = new Map(
      (officeComps ?? []).filter(c => cleanNipDigits(c.nip)).map(c => [cleanNipDigits(c.nip), String(c.id)]),
    )
    const sellerNip = seller ? cleanNipDigits((seller as { nip?: string | null }).nip) : ''

    let checked = 0
    let found = 0
    for (let offset = 0; Date.now() < deadline; offset += PAGE) {
      let q = db
        .from('ksef_imported_invoices')
        .select(COLS)
        .eq('subject_type', 'Subject2')
        .is('misk_sales_invoice_id', null)
        .gte('issue_date', from)
        .order('created_at', { ascending: true })
        .order('id')
        .range(offset, offset + PAGE - 1)
      if (since) q = q.gte('created_at', since)
      const { data, error } = await q
      if (error) return { checked, found, error: safeErrorText(error.message) }
      const rows = data ?? []
      const hits = rows
        .filter(r => !demoIds.has(String(r.company_id)))
        .filter(r => !sellerNip || cleanNipDigits(r.seller_nip) !== sellerNip)
        .map(r => ({ r, matched: outsideAccountingMatch(r, from) }))
        .filter(h => h.matched)
      checked += rows.length
      if (hits.length) {
        const { error: insErr } = await db.from('misk_outside_accounting_invoices').upsert(
          hits.map(({ r, matched }) => ({
            purchase_id: r.id,
            company_id: r.company_id,
            seller_nip: cleanNipDigits(r.seller_nip) || null,
            seller_name: r.seller_name ?? null,
            invoice_number: r.invoice_number ?? null,
            issue_date: r.issue_date ?? null,
            net_pln: Number(r.net_pln ?? r.net_amount) || 0,
            matched: matched!,
            seller_office_id: officeByNip.get(cleanNipDigits(r.seller_nip)) ?? null,
          })),
          { onConflict: 'purchase_id', ignoreDuplicates: true },
        )
        if (insErr) return { checked, found, error: safeErrorText(insErr.message) }
        found += hits.length
      }
      if (rows.length < PAGE) break
    }
    return { checked, found }
  } catch (e) {
    return { checked: 0, found: 0, error: safeErrorText(e) }
  }
}

/** Lista dla superadmina z nazwą firmy, biurami, które ją prowadzą w MiSK, i biurem-sprzedawcą (jeśli jest w MiSK). */
export async function outsideAccountingOverview(status: 'new' | 'all' = 'new') {
  const db = createServiceRoleClient()
  let q = db.from('misk_outside_accounting_invoices').select('*').order('issue_date', { ascending: false }).limit(500)
  if (status === 'new') q = q.eq('status', 'new')
  const { data, error } = await q
  if (error) throw new Error(error.message)
  const rows = data ?? []
  const ids = [
    ...new Set(rows.flatMap(r => [String(r.company_id), r.seller_office_id ? String(r.seller_office_id) : ''])),
  ].filter(Boolean)
  const { data: comps } = ids.length
    ? await db.from('companies').select('id, name, nip').in('id', ids)
    : { data: [] as { id: string; name: string; nip: string | null }[] }
  const name = new Map((comps ?? []).map(c => [String(c.id), String(c.name ?? '')]))
  // Ile wpisów ma firma łącznie (żeby było widać „ta firma wrzuca usługi księgowe”)
  const perCompany = new Map<string, number>()
  for (const r of rows) perCompany.set(String(r.company_id), (perCompany.get(String(r.company_id)) ?? 0) + 1)
  return rows.map(r => ({
    id: String(r.id),
    companyId: String(r.company_id),
    company: name.get(String(r.company_id)) ?? '—',
    companyCount: perCompany.get(String(r.company_id)) ?? 1,
    sellerName: (r.seller_name as string | null) ?? null,
    sellerNip: (r.seller_nip as string | null) ?? null,
    sellerOffice: r.seller_office_id ? (name.get(String(r.seller_office_id)) ?? 'biuro w MiSK') : null,
    number: (r.invoice_number as string | null) ?? null,
    issueDate: (r.issue_date as string | null) ?? null,
    net: Number(r.net_pln) || 0,
    matched: String(r.matched),
    status: String(r.status),
    note: (r.note as string | null) ?? null,
  }))
}

export async function setOutsideAccountingStatus(id: string, status: string, note?: string | null) {
  if (!['new', 'explained', 'ignored'].includes(status)) return 'Zły status'
  const { error } = await createServiceRoleClient()
    .from('misk_outside_accounting_invoices')
    .update({ status, note: note?.slice(0, 500) ?? null, updated_at: new Date().toISOString() })
    .eq('id', id)
  return error ? safeErrorText(error.message) : null
}
