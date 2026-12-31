/** Przyjęcie z faktury (ruch 'in') potrzebne do wyliczenia wydania na budowę. */
export interface InMove {
  item_id: string
  ksef_invoice_id: string
  line_no: number
  qty: number
  move_date: string
  unit_price: number | null
  invoice_number: string | null
  seller_name: string | null
}
export interface InvoiceAssignment {
  project_id: string | null
  cost_split: boolean
  /** Kategoria „Na magazyn”: towar zostaje na stanie, nawet gdy faktura ma budowę */
  to_stock?: boolean
}
export interface LineAssignment {
  project_id: string | null
  to_stock?: boolean
}

/** Kategoria kosztu oznaczająca zakup na stan magazynu (np. „Na magazyn”, „Na stan”). */
export const isStockCategory = (name: string | null | undefined) => !!name && /magazyn|na\s*stan/i.test(name)
export interface DesiredIssue extends InMove {
  project_id: string
}

/**
 * Wydania na budowę wynikające z przypisania faktur zakupowych:
 * faktura przypisana w całości do projektu → każda jej pozycja schodzi z magazynu na ten projekt;
 * faktura rozbita na pozycje (cost_split) → schodzą tylko pozycje z przypisanym projektem.
 * Kategoria „Na magazyn” (faktury albo pozycji) → towar zostaje na stanie; wydanie na budowę zaznacza się potem w Magazynie.
 */
export function desiredIssues(
  ins: InMove[],
  invoices: Map<string, InvoiceAssignment>,
  allocations: Map<string, LineAssignment>,
): DesiredIssue[] {
  const out: DesiredIssue[] = []
  for (const m of ins) {
    const inv = invoices.get(m.ksef_invoice_id)
    if (!inv) continue
    const a = inv.cost_split
      ? allocations.get(`${m.ksef_invoice_id}:${m.line_no}`)
      : { project_id: inv.project_id, to_stock: inv.to_stock }
    if (a?.project_id && !a.to_stock) out.push({ ...m, project_id: a.project_id })
  }
  return out
}
