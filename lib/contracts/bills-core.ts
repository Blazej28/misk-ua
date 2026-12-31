/**
 * Rachunki przy umowie (audyt CON-02). Dwie umowy z tym samym kontrahentem mają ten sam NIP, więc sam NIP nie mówi,
 * której umowy dotyczy faktura. Dowodem jest dokument faktury przypięty do umowy (Moje dokumenty → „Teczka”).
 */
export interface BillAllocation {
  invoice_id: string
  contract_id: string
}

/** Rachunki tej umowy i nieprzypisane do żadnej; przypisane tylko do innej umowy znikają z listy. */
export function splitBills<B extends { id: string }>(bills: B[], allocations: BillAllocation[], contractId: string) {
  const own = new Set(allocations.filter(a => a.contract_id === contractId).map(a => a.invoice_id))
  const taken = new Set(allocations.map(a => a.invoice_id))
  return {
    bills: bills.filter(b => own.has(b.id)),
    unassigned: bills.filter(b => !taken.has(b.id)),
  }
}
