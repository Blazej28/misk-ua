import crypto from 'crypto'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { agencyLogoForProject } from '@/lib/work-agency/projects-server'
import { DEFAULT_PRINT_TEMPLATE, invoiceLogo, isPrintTemplate } from './print-template'

/** Ten sam skrót co md5(logo_data) w migracji (logo zapisane raz na firmę, faktury wskazują wersję). */
export const logoHash = (logo: string) => crypto.createHash('md5').update(logo, 'utf8').digest('hex')

/**
 * Przy wystawieniu: zapisuje przy fakturze szablon i bieżące logo firmy.
 * Gdy coś się nie uda (np. baza bez migracji), faktura zostaje bez zapisu i rysuje się jak dotąd
 * (szablon z wdrożenia, bieżące logo) – wystawienia to nie blokuje.
 */
export async function snapshotInvoicePrint(invoiceId: string, companyId: string): Promise<void> {
  const supabase = createServiceRoleClient()
  try {
    const [{ data: st }, { data: inv }] = await Promise.all([
      supabase.from('invoice_settings').select('logo_data').eq('company_id', companyId).maybeSingle(),
      supabase.from('sales_invoices').select('project_id').eq('id', invoiceId).maybeSingle(),
    ])
    // Faktura na projekt agencji pracy (np. „Tashir → Stocznia”): logo agencji, sprzedawca bez zmian
    const logo =
      (await agencyLogoForProject(companyId, inv?.project_id)) || (st?.logo_data as string | null | undefined) || null
    let logoId: string | null = null
    if (logo) {
      const hash = logoHash(logo)
      const up = await supabase
        .from('invoice_print_logos')
        .upsert(
          { company_id: companyId, hash, logo_data: logo },
          { onConflict: 'company_id,hash', ignoreDuplicates: true },
        )
      if (up.error) throw new Error(up.error.message)
      const { data: row, error } = await supabase
        .from('invoice_print_logos')
        .select('id')
        .eq('company_id', companyId)
        .eq('hash', hash)
        .maybeSingle()
      if (error || !row) throw new Error(error?.message ?? 'brak zapisanego logo')
      logoId = row.id as string
    }
    const { error } = await supabase
      .from('sales_invoices')
      .update({ print_template: DEFAULT_PRINT_TEMPLATE, print_logo_id: logoId })
      .eq('id', invoiceId)
      .is('print_template', null)
    if (error) throw new Error(error.message)
  } catch (e) {
    console.error('[snapshotInvoicePrint]', invoiceId, (e as Error).message)
  }
}

/** Logo do podglądu faktury: zapisane przy wystawieniu albo (bez zapisu) bieżące logo firmy. */
export async function logoForInvoice(inv: Record<string, unknown> & { company_id: string }): Promise<string | null> {
  const supabase = createServiceRoleClient()
  if (isPrintTemplate(inv.print_template)) {
    if (!inv.print_logo_id) return null
    const { data } = await supabase
      .from('invoice_print_logos')
      .select('logo_data')
      .eq('id', String(inv.print_logo_id))
      .maybeSingle()
    // Wersja logo zniknęła (nie powinna): bieżące logo zamiast pustego miejsca
    if (data?.logo_data)
      return invoiceLogo({ print_template: String(inv.print_template) }, data.logo_data as string, null)
  }
  const agency = await agencyLogoForProject(inv.company_id, inv.project_id)
  if (agency) return agency
  const { data } = await supabase
    .from('invoice_settings')
    .select('logo_data')
    .eq('company_id', inv.company_id)
    .maybeSingle()
  return (data?.logo_data as string | null | undefined) ?? null
}
