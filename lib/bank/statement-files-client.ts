'use client'

import { appendUploadFile } from '@/lib/storage/staged-upload'

/** Wgrywa wyciąg z banku (PDF) za miesiąc do rachunku firmy; rzuca błąd z komunikatem z serwera. */
export async function uploadStatementFile(o: {
  companyId: string
  month: string
  file: File
  accountId?: string | null
  /** numer rachunku z pliku – ma pierwszeństwo przed wybranym rachunkiem */
  accountNumber?: string | null
  auto?: boolean
}) {
  const fd = new FormData()
  await appendUploadFile(fd, o.companyId, o.file)
  fd.append('company_id', o.companyId)
  fd.append('month', o.month)
  if (o.accountId) fd.append('bank_account_id', o.accountId)
  if (o.accountNumber) fd.append('account', o.accountNumber)
  if (o.auto) fd.append('auto', '1')
  const res = await fetch('/api/invoicing/bank/statements', { method: 'POST', body: fd })
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Nie udało się wgrać wyciągu')
}
