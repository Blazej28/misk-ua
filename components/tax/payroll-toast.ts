import { toast } from 'sonner'

/** Odpowiedź „Wgraj PDF od księgowej”, gdy PDF okazał się listą płac / listą rachunków / rachunkiem. */
export interface PayrollImportReply {
  message?: string
  warnings?: string[]
  payroll?: { list_id: string | null; label: string } | null
}

/** Pokazuje wynik zapisu listy płac w Kadrach (z przyciskiem do listy). Zwraca true, gdy to był dokument płacowy. */
export function showPayrollImport(json: PayrollImportReply): boolean {
  if (!json.payroll) return false
  const id = json.payroll.list_id
  toast.success(json.message ?? `${json.payroll.label}: zapisano w Kadrach`, {
    duration: 12000,
    action: id ? { label: 'Otwórz listę', onClick: () => window.location.assign(`/hr/payroll/${id}`) } : undefined,
  })
  for (const w of json.warnings ?? []) toast.warning(w, { duration: 12000 })
  return true
}
