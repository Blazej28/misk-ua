import { createServiceRoleClient } from '@/lib/supabase/server'
import { clientFor, extractDueDate } from '@/lib/invoicing/purchase-due'
import { applyPaidOnSpotToInvoice } from '@/lib/invoicing/paid-on-spot'

/**
 * Uzupełnia treść (XML) faktur zakupowych z KSeF, których jeszcze nie pobrano.
 * Synchronizacja z KSeF zapisuje tylko nagłówki (kwoty, dostawca), a pozycje faktury są w XML –
 * bez niego MiSKA nie przeszuka pozycji (np. „ile pozycji z rigipsem”). Najnowsze faktury najpierw.
 * Przy błędzie 429 (limit KSeF) przerywa i zwraca `limited`.
 */
export async function runXmlBackfill(deadline: number, batch = 100) {
  const supabase = createServiceRoleClient()
  const { data: integrations } = await supabase
    .from('ksef_integrations')
    .select('company_id')
    .in('connection_status', ['connected', 'permissions_granted'])
  const companyIds = (integrations ?? []).map(i => i.company_id as string)
  const out = { downloaded: 0, failed: 0, remaining: 0, limited: false }
  if (!companyIds.length) return out

  const clients = new Map<string, Awaited<ReturnType<typeof clientFor>> | null>()
  const failedIds = new Set<string>()
  const deadCompanies = new Set<string>()
  while (Date.now() < deadline && !out.limited && deadCompanies.size < companyIds.length) {
    const { data, error } = await supabase
      .from('ksef_imported_invoices')
      .select('id, company_id, ksef_number, due_date')
      .in('company_id', companyIds.filter(id => !deadCompanies.has(id)))
      .eq('subject_type', 'Subject2')
      .is('xml_content', null)
      .not('ksef_number', 'is', null)
      .order('issue_date', { ascending: false })
      .order('id')
      .limit(batch + failedIds.size)
    if (error) throw new Error(error.message)
    const todo = (data ?? []).filter(r => !failedIds.has(r.id as string) && !deadCompanies.has(r.company_id as string))
    if (!todo.length) break
    for (const inv of todo) {
      if (Date.now() > deadline) break
      const companyId = inv.company_id as string
      if (deadCompanies.has(companyId)) continue
      if (!clients.has(companyId)) clients.set(companyId, await clientFor(companyId).catch(() => null))
      const c = clients.get(companyId)
      if (!c) {
        deadCompanies.add(companyId)
        out.failed++
        continue
      }
      try {
        const xml = await c.client.downloadInvoiceXml(c.nip, inv.ksef_number as string)
        const now = new Date().toISOString()
        await supabase
          .from('ksef_imported_invoices')
          .update({
            xml_content: xml,
            xml_downloaded_at: now,
            ...(inv.due_date ? {} : { due_date: extractDueDate(xml), due_date_checked_at: now }),
          })
          .eq('id', inv.id)
          .is('xml_content', null)
        // Zapłacono gotówką / kartą (dane z faktury): od razu oznacz jako zapłaconą
        await applyPaidOnSpotToInvoice(inv.id as string).catch(e => console.error('[xml-backfill] paid-on-spot:', (e as Error).message))
        out.downloaded++
      } catch (e) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const status = (e as any)?.response?.status
        if (status === 429) {
          // Limit KSeF dla tej firmy (np. tuż po dużej synchronizacji): pomiń ją w tym przebiegu, pozostałe firmy idą dalej
          deadCompanies.add(companyId)
          if (deadCompanies.size >= companyIds.length) out.limited = true
          continue
        }
        console.error('[xml-backfill] download failed:', (e as Error).message)
        failedIds.add(inv.id as string)
        out.failed++
      }
    }
  }
  console.log('[xml-backfill]', JSON.stringify({ ...out, skippedCompanies: [...deadCompanies] }))
  const { count } = await supabase
    .from('ksef_imported_invoices')
    .select('id', { count: 'exact', head: true })
    .in('company_id', companyIds)
    .eq('subject_type', 'Subject2')
    .is('xml_content', null)
    .not('ksef_number', 'is', null)
  out.remaining = count ?? 0
  return out
}
