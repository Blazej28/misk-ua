/** „Podejrzyj i wybierz faktury” → „Importuj” (okno importu z KSeF): zapis wybranych faktur. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function importSelectedKsefInvoices(companyId: string | undefined, invoices: any[]): Promise<void> {
  const response = await fetch('/api/ksef/invoices/import', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      companyId,
      selectedInvoices: invoices.map(inv => ({
        ksefNumber: inv.ksefNumber,
        invoiceNumber: inv.invoiceNumber,
        sellerNip: inv.sellerNip,
        sellerName: inv.sellerName,
        buyerNip: inv.buyerNip,
        buyerName: inv.buyerName,
        netAmount: inv.netAmount,
        vatAmount: inv.vatAmount,
        grossAmount: inv.grossAmount,
        currency: inv.currency,
        invoiceType: inv.invoiceType,
        subjectType: inv.subject_type,
        issueDate: inv.issueDate,
        invoicingDate: inv.invoicingDate,
      })),
    }),
  })
  if (!response.ok) throw new Error('Import failed')
}
