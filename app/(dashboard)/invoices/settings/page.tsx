import { redirect } from 'next/navigation'

// Ustawienia faktur przeniesiono do Ustawień (ikona w prawym górnym rogu).
// Stary adres przekierowuje, z zachowaniem zakładki (?tab=…).
export default async function OldInvoiceSettingsRedirect({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const sp = await searchParams
  const tab = typeof sp.tab === 'string' ? sp.tab : null
  redirect(tab ? `/settings/invoices?tab=${encodeURIComponent(tab)}` : '/settings/invoices')
}
