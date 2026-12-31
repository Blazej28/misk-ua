import type { ModuleKey } from '@/lib/modules'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { invoicePrefill, linkInvoice } from '@/lib/service-orders/server'
import * as jobTime from '@/lib/job-time/server'
import * as rental from '@/lib/equipment-rental/server'
import * as premises from '@/lib/premises-rental/server'
import * as passes from '@/lib/service-passes/server'
import * as agency from '@/lib/work-agency/hours-server'
import type { InvoiceSource, ModuleInvoice } from './invoice-source'

const LINKED_TABLES = [
  'service_orders',
  'job_time_entries',
  'equipment_rentals',
  'rental_months',
  'service_passes',
  'agency_timesheets',
] as const

interface Handler {
  module: ModuleKey
  table: (typeof LINKED_TABLES)[number]
  prefill: (companyId: string, ids: string[]) => Promise<ModuleInvoice | { error: string }>
  link: (companyId: string, invoiceId: string, ids: string[]) => Promise<void>
}

/** Moduły, z których powstaje faktura. Nowy moduł: wpis tutaj i w INVOICE_SOURCES. */
export const INVOICE_SOURCE_HANDLERS: Record<InvoiceSource, Handler> = {
  zlecenia: { module: 'service_orders', table: 'service_orders', prefill: invoicePrefill, link: linkInvoice },
  czas: { module: 'job_time', table: 'job_time_entries', prefill: jobTime.invoicePrefill, link: jobTime.linkInvoice },
  wypozyczenia: {
    module: 'equipment_rental',
    table: 'equipment_rentals',
    prefill: rental.invoicePrefill,
    link: rental.linkInvoice,
  },
  najem: { module: 'rentals', table: 'rental_months', prefill: premises.invoicePrefill, link: premises.linkInvoice },
  karnety: { module: 'passes', table: 'service_passes', prefill: passes.invoicePrefill, link: passes.linkInvoice },
  agencja: {
    module: 'work_agency',
    table: 'agency_timesheets',
    prefill: agency.invoicePrefill,
    link: agency.linkInvoice,
  },
}

export const MODULE_TAKEN =
  'Do tej pozycji jest już faktura albo zmieniła ją inna osoba. Wróć do modułu i sprawdź, zanim wystawisz kolejną.'

/**
 * Wiąże rekordy modułu z nową fakturą przed jej wystawieniem. Zwraca false, gdy choć jeden rekord ma już fakturę
 * (dwie osoby fakturują to samo) albo zniknął: wtedy nic nie zostaje powiązane, a faktury nie wolno wystawić.
 */
export async function claimModuleRecords(
  source: InvoiceSource,
  companyId: string,
  invoiceId: string,
  ids: string[],
): Promise<boolean> {
  const h = INVOICE_SOURCE_HANDLERS[source]
  await h.link(companyId, invoiceId, ids)
  const { count, error } = await createServiceRoleClient()
    .from(h.table)
    .select('id', { count: 'exact', head: true })
    .eq('company_id', companyId)
    .eq('invoice_id', invoiceId)
  if (error) throw new Error(error.message)
  if (count === ids.length) return true
  await releaseModuleRecords(companyId, invoiceId)
  return false
}

/** Anulowana faktura zwalnia zlecenie, godziny, wypożyczenie albo miesiąc najmu: można wystawić nową fakturę. */
export async function releaseModuleRecords(companyId: string, invoiceId: string): Promise<void> {
  for (const table of LINKED_TABLES) {
    const { error } = await createServiceRoleClient()
      .from(table)
      .update({ invoice_id: null })
      .eq('company_id', companyId)
      .eq('invoice_id', invoiceId)
    if (error) console.error(`[modul-faktura] zwolnienie ${table}:`, error.message)
  }
}
