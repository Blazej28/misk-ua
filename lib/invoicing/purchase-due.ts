import { outOfTime } from '@/lib/cron/partial'
import { ksefEnvironment } from '@/lib/ksef/environment'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { createKsefClient } from '@/lib/ksef/ksef-client'
import { getToken } from '@/lib/ksef/sync-company'
import { todayInPoland } from '@/lib/insurance/reminders'
import {
  PAYMENT_DUE_DAYS_BEFORE,
  PAYMENT_DUE_DAYS_OVERDUE,
  PAYMENT_DUE_LINK,
  digestMessage,
  extractDueDate,
  remaining,
  type DueInvoice,
} from './purchase-due-core'
import { allRows } from '@/lib/supabase/fetch-all'

export * from './purchase-due-core'

/**
 * Faktury zakupowe do zapłaty (ksef_imported_invoices, subject_type = Subject2):
 *  - termin płatności (due_date) z XML KSeF albo wpisany ręcznie,
 *  - codzienne zestawienie w dzwonku: faktury z terminem w ciągu 7 dni i po terminie,
 *    jedno powiadomienie na firmę dziennie, aż faktura zostanie oznaczona jako zapłacona.
 * Wołane z cronów: /api/cron/ksef-sync (uzupełnianie terminów) i /api/cron/daily (zestawienie).
 */

/**
 * Codzienne zestawienie „do zapłaty”: jedno powiadomienie na firmę dziennie.
 * Wczorajsze nieprzeczytane zestawienie oznaczamy jako zamknięte, żeby w dzwonku było tylko aktualne.
 */
export async function runPurchaseDueReminders(deadline?: number, today = todayInPoland()) {
  const supabase = createServiceRoleClient()
  const from = new Date(Date.parse(today + 'T12:00:00Z') - PAYMENT_DUE_DAYS_OVERDUE * 86_400_000)
    .toISOString()
    .slice(0, 10)
  const to = new Date(Date.parse(today + 'T12:00:00Z') + PAYMENT_DUE_DAYS_BEFORE * 86_400_000)
    .toISOString()
    .slice(0, 10)
  const { data, error } = await allRows(
    supabase
      .from('ksef_imported_invoices')
      .select('id, company_id, invoice_number, seller_name, seller_nip, gross_amount, paid_amount, currency, due_date')
      .eq('subject_type', 'Subject2')
      .not('review_status', 'in', '(hidden,rejected)')
      .or('payment_status.is.null,payment_status.neq.paid')
      .gte('due_date', from)
      .lte('due_date', to)
      .order('due_date', { ascending: true }),
  )
  if (error) throw new Error(error.message)

  const byCompany = new Map<string, DueInvoice[]>()
  for (const r of data ?? []) {
    if (remaining(r) <= 0) continue
    const list = byCompany.get(r.company_id) ?? []
    list.push(r as DueInvoice)
    byCompany.set(r.company_id, list)
  }

  const out = { invoices: (data ?? []).length, companies: byCompany.size, sent: 0, skipped: 0 }
  for (const [i, [companyId, invoices]] of [...byCompany].entries()) {
    if (outOfTime(deadline, 'faktury do zapłaty (firmy)', byCompany.size - i)) break
    const { data: prev } = await supabase
      .from('client_notifications')
      .select('id, status, metadata')
      .eq('company_id', companyId)
      .eq('type', 'payment_due')
      .order('created_at', { ascending: false })
      .limit(10)
    if ((prev ?? []).some(p => (p.metadata as { date?: string } | null)?.date === today)) {
      out.skipped++
      continue
    }
    const msg = digestMessage(invoices, today)
    const { error: insErr } = await supabase.from('client_notifications').insert({
      company_id: companyId,
      title: msg.title,
      body: msg.body,
      type: 'payment_due',
      status: 'unread',
      metadata: {
        date: today,
        link: PAYMENT_DUE_LINK,
        invoice_ids: invoices.map(i => i.id),
        total: msg.total,
        overdue: msg.overdue,
      },
    })
    if (insErr) {
      console.error('[purchase-due] insert failed:', insErr.message)
      continue
    }
    const stale = (prev ?? []).filter(p => p.status === 'unread').map(p => p.id)
    if (stale.length) await supabase.from('client_notifications').update({ status: 'resolved' }).in('id', stale)
    out.sent++
  }
  return out
}

/**
 * Uzupełnianie terminów płatności: dla niezapłaconych faktur zakupowych bez terminu pobiera XML z KSeF
 * (raz na fakturę: due_date_checked_at) i zapisuje termin. Najnowsze faktury najpierw.
 */
export async function runDueDateBackfill(deadline: number, maxPerRun = 60) {
  const supabase = createServiceRoleClient()
  const since = new Date(Date.now() - 120 * 86_400_000).toISOString().slice(0, 10)
  // Tylko firmy z działającym połączeniem z KSeF (inaczej każda próba kończyłaby się błędem)
  const { data: integrations } = await supabase
    .from('ksef_integrations')
    .select('company_id')
    .in('connection_status', ['connected', 'permissions_granted'])
  const companyIds = (integrations ?? []).map(i => i.company_id as string)
  if (!companyIds.length) return { candidates: 0, checked: 0, found: 0, failed: 0 }
  const { data, error } = await supabase
    .from('ksef_imported_invoices')
    .select('id, company_id, ksef_number, xml_content')
    .in('company_id', companyIds)
    .eq('subject_type', 'Subject2')
    .not('review_status', 'in', '(hidden,rejected)')
    .or('payment_status.is.null,payment_status.neq.paid')
    .is('due_date', null)
    .is('due_date_checked_at', null)
    .not('ksef_number', 'is', null)
    .gte('issue_date', since)
    .order('issue_date', { ascending: false })
    .limit(maxPerRun)
  if (error) throw new Error(error.message)

  const out = { candidates: (data ?? []).length, checked: 0, found: 0, failed: 0 }
  const clients = new Map<string, { client: ReturnType<typeof createKsefClient>; nip: string } | null>()
  for (const inv of data ?? []) {
    if (Date.now() > deadline) break
    let xml: string | null = inv.xml_content
    if (!xml) {
      if (!clients.has(inv.company_id)) clients.set(inv.company_id, await clientFor(inv.company_id).catch(() => null))
      const c = clients.get(inv.company_id)
      if (!c) {
        out.failed++
        continue
      }
      try {
        xml = await c.client.downloadInvoiceXml(c.nip, inv.ksef_number)
      } catch (e) {
        console.error('[purchase-due] xml download failed:', (e as Error).message)
        out.failed++
        continue
      }
    }
    const due = extractDueDate(xml)
    const now = new Date().toISOString()
    await supabase
      .from('ksef_imported_invoices')
      .update({
        due_date: due,
        due_date_checked_at: now,
        ...(inv.xml_content ? {} : { xml_content: xml, xml_downloaded_at: now }),
      })
      .eq('id', inv.id)
      .is('due_date', null)
    if (!inv.xml_content) {
      const { applyPaidOnSpotToInvoice } = await import('./paid-on-spot')
      await applyPaidOnSpotToInvoice(inv.id).catch(e =>
        console.error('[purchase-due] paid-on-spot:', (e as Error).message),
      )
    }
    out.checked++
    if (due) out.found++
  }
  return out
}

export async function clientFor(companyId: string) {
  const supabase = createServiceRoleClient()
  const [{ data: company }, { data: integration }] = await Promise.all([
    supabase.from('companies').select('nip').eq('id', companyId).maybeSingle(),
    supabase
      .from('ksef_integrations')
      .select('access_token, refresh_token, token_valid_until')
      .eq('company_id', companyId)
      .maybeSingle(),
  ])
  if (!company?.nip || !integration) return null
  const token = await getToken(supabase, companyId, company.nip, integration as Record<string, string | null>)
  const client = createKsefClient({
    companyId,
    nip: company.nip,
    environment: ksefEnvironment(),
    authMethod: 'certificate',
    canReceiveInvoices: true,
    canSendInvoices: false,
  })
  client.setTokens(token, '', new Date(Date.now() + 10 * 60 * 1000).toISOString())
  return { client, nip: company.nip as string }
}
