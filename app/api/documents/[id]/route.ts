import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireRowCompanyAccess } from '@/lib/auth/company-access'
import { parseAmount, parseDate, projectInCompany, syncTxCoverage } from '@/lib/documents/payment'

export const dynamic = 'force-dynamic'

/**
 * PATCH /api/documents/:id — body { project_id?, bank_transaction_id?, amount?, doc_date?, counterparty?, verification_status?, tax_authority? }
 * Przypisanie dokumentu do projektu i podpięcie płatności (operacji z wyciągu tej samej firmy).
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireRowCompanyAccess('documents', id, { permission: 'documents' })
  if (g.error) return g.error
  const companyId = g.companyId
  if (!companyId) return jsonError(400, 'Dokument nie jest przypisany do firmy')

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const supabase = createServiceRoleClient()
  const { data: doc } = await supabase.from('documents').select('id, bank_transaction_id').eq('id', id).single()
  if (!doc) return jsonError(404, 'Nie znaleziono')

  const patch: Record<string, unknown> = {}

  if ('project_id' in body) {
    const pid = typeof body.project_id === 'string' && body.project_id ? body.project_id : null
    if (pid && !(await projectInCompany(pid, companyId))) return jsonError(400, 'Ten projekt nie należy do tej firmy')
    patch.project_id = pid
  }
  if ('amount' in body) {
    const a = parseAmount(body.amount)
    if (Number.isNaN(a)) return jsonError(400, 'Nieprawidłowa kwota')
    patch.amount = a
  }
  if ('doc_date' in body) {
    const d = parseDate(body.doc_date)
    if (d === undefined) return jsonError(400, 'Nieprawidłowa data')
    patch.doc_date = d
  }
  if ('counterparty' in body) {
    patch.counterparty = typeof body.counterparty === 'string' && body.counterparty.trim() ? body.counterparty.trim().slice(0, 300) : null
  }

  if ('verification_status' in body) {
    // Potwierdzenie „dotyczy firmy” albo ponowne oznaczenie do weryfikacji
    if (body.verification_status !== 'ok' && body.verification_status !== 'to_verify') return jsonError(400, 'Nieprawidłowy status weryfikacji')
    patch.verification_status = body.verification_status
    if (body.verification_status === 'ok') patch.verification_note = `Potwierdzone ręcznie (${new Date().toISOString().slice(0, 10)})`
  }
  if ('tax_authority' in body) {
    // Przeniesienie do „Podatki i ZUS” albo z powrotem do dokumentów
    const t = body.tax_authority
    if (t !== null && t !== 'zus' && t !== 'us') return jsonError(400, 'Nieprawidłowa sekcja')
    patch.tax_authority = t
  }

  const prevTx = (doc.bank_transaction_id as string | null) ?? null
  let nextTx = prevTx
  if ('bank_transaction_id' in body) {
    // Operacje z wyciągu są w module Finanse — podpięcie płatności wymaga tego uprawnienia
    if (!g.access.permissions.includes('finance')) return jsonError(403, 'Nie masz uprawnień do wyciągów bankowych')
    nextTx = typeof body.bank_transaction_id === 'string' && body.bank_transaction_id ? body.bank_transaction_id : null
    if (nextTx) {
      const { data: tx } = await supabase.from('bank_transactions').select('id').eq('id', nextTx).eq('company_id', companyId).maybeSingle()
      if (!tx) return jsonError(400, 'Ta operacja nie należy do tej firmy')
    }
    patch.bank_transaction_id = nextTx
  }

  if (!Object.keys(patch).length) return jsonError(400, 'Brak zmian')
  patch.updated_at = new Date().toISOString()

  const { data, error } = await supabase.from('documents').update(patch).eq('id', id).select('*').single()
  if (error) return jsonError(500, 'Nie udało się zapisać zmian')

  // Pokrycie operacji: stara i nowa (także gdy zmieniła się kwota dokumentu)
  const touched = new Set([prevTx, nextTx].filter((t): t is string => !!t))
  for (const t of touched) await syncTxCoverage(t)

  return NextResponse.json({ success: true, document: data })
}
