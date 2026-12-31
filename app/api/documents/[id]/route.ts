import { apiError } from '@/lib/http/api-errors'
import { queueStoredFiles } from '@/lib/storage/retention'
import { storagePathInUse } from '@/lib/security/storage-path'
import { NextRequest, NextResponse, after } from 'next/server'
import { checkCompanyIfClosed } from '@/lib/closing/check'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, ownsRecord, requireRowCompanyAccess } from '@/lib/auth/company-access'
import { deleteDocumentTx, parseAmount, parseDate, projectInCompany, saveDocumentTx } from '@/lib/documents/payment'
import { txHiddenFromAccountant } from '@/lib/bank/accountant-visibility'
import { validFolderKey } from '@/lib/contracts/folders'
import { deleteObligations } from '@/lib/tax/payments'
import { todayInCountry } from '@/lib/today'

export const dynamic = 'force-dynamic'

/** Rodzaje, na które można zmienić dokument w „Moje dokumenty” (bez notatki i raportu z kasy – mają osobne formularze). */
const CHANGEABLE_TYPES = [
  'cost_invoice',
  'sales_invoice',
  'receipt',
  'policy',
  'contract',
  'protocol',
  'license',
  'bank_statement',
  'other',
  'non_accounting',
] as const

/**
 * PATCH /api/documents/:id — body { project_id?, bank_transaction_id?, amount?, doc_date?, counterparty?, verification_status?, tax_authority? }
 * Przypisanie dokumentu do projektu i podpięcie płatności (operacji z wyciągu tej samej firmy).
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireRowCompanyAccess('documents', id, { permission: 'documents', ownOnly: true, write: true })
  if (g.error) return g.error
  const companyId = g.companyId
  if (!companyId) return apiError(400, 'document_not_in_company')
  after(() => checkCompanyIfClosed(companyId))

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const supabase = createServiceRoleClient()
  const { data: doc } = await supabase
    .from('documents')
    .select('id, bank_transaction_id, ksef_invoice_id, sales_invoice_id, document_type, file_path, uploaded_by')
    .eq('id', id)
    .single()
  if (!doc || !ownsRecord(g.access, doc.uploaded_by)) return apiError(404, 'not_found')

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
    if (d === undefined) return apiError(400, 'invalid_date')
    patch.doc_date = d
  }
  if ('counterparty' in body) {
    patch.counterparty =
      typeof body.counterparty === 'string' && body.counterparty.trim() ? body.counterparty.trim().slice(0, 300) : null
  }

  if ('verification_status' in body) {
    // Potwierdzenie „dotyczy firmy” albo ponowne oznaczenie do weryfikacji
    if (body.verification_status !== 'ok' && body.verification_status !== 'to_verify')
      return jsonError(400, 'Nieprawidłowy status weryfikacji')
    patch.verification_status = body.verification_status
    if (body.verification_status === 'ok') patch.verification_note = `Potwierdzone ręcznie (${todayInCountry()})`
  }
  if ('tax_authority' in body) {
    // Przeniesienie do „Podatki i ZUS” albo z powrotem do dokumentów
    const t = body.tax_authority
    if (t !== null && t !== 'zus' && t !== 'us') return jsonError(400, 'Nieprawidłowa sekcja')
    patch.tax_authority = t
  }

  let retype: string | null = null
  if ('document_type' in body) {
    // Zakupy → „Faktury i paragony ze zdjęć” → „Usuń / to nie nasz dokument” (plik zostaje w „Moje dokumenty”)
    // oraz Moje dokumenty → ⋯ → „Zmień rodzaj” (poprawka rodzaju rozpoznanego przez AI)
    const t = String(body.document_type ?? '')
    if (!(CHANGEABLE_TYPES as readonly string[]).includes(t)) return jsonError(400, 'Nieprawidłowy rodzaj dokumentu')
    if (doc.ksef_invoice_id)
      return jsonError(409, 'Документ уже пов’язаний з рахунком у Закупівлях – змініть його в Рахунки → Закупівлі')
    if (doc.sales_invoice_id && t !== 'sales_invoice')
      return jsonError(409, 'Документ уже пов’язаний з рахунком у Продажах – змініть його в Рахунки → Продажі')
    if (doc.document_type === 'note' || doc.document_type === 'cash_report')
      return jsonError(409, 'Цей документ не можна змінити на інший тип')
    patch.document_type = t
    patch.purchase_ai_error = null
    if (t !== doc.document_type) retype = t
  }

  if ('folder_key' in body || 'company_contract_id' in body) {
    // Teczka dokumentu (Moje dokumenty → „Teczka”) i przypięcie do umowy z „Umowy”
    const contractId =
      typeof body.company_contract_id === 'string' && body.company_contract_id ? body.company_contract_id : null
    if (contractId) {
      const { data: c } = await supabase
        .from('company_contracts')
        .select('id, company_id, category')
        .eq('id', contractId)
        .maybeSingle()
      if (!c || c.company_id !== companyId) return jsonError(400, 'Ta umowa nie należy do tej firmy')
      patch.company_contract_id = contractId
      patch.folder_key = c.category
    } else {
      if ('company_contract_id' in body) patch.company_contract_id = null
      if ('folder_key' in body) {
        const key = body.folder_key
        if (key === null || key === '') patch.folder_key = null
        else if (!validFolderKey(key)) return jsonError(400, 'Nieprawidłowa teczka')
        else {
          if (key.startsWith('f:')) {
            const { data: f } = await supabase
              .from('company_doc_folders')
              .select('company_id')
              .eq('id', key.slice(2))
              .maybeSingle()
            if (f?.company_id !== companyId) return jsonError(400, 'Ta teczka nie należy do tej firmy')
          }
          patch.folder_key = key
        }
      }
    }
  }
  if ('refund_status' in body) {
    if (![null, 'to_refund', 'refunded'].includes(body.refund_status as string | null))
      return jsonError(400, 'Nieprawidłowy status zwrotu')
    patch.refund_status = body.refund_status
  }
  const prevTx = (doc.bank_transaction_id as string | null) ?? null
  let nextTx = prevTx
  if ('bank_transaction_id' in body) {
    // Operacje z wyciągu są w module Finanse — podpięcie płatności wymaga tego uprawnienia
    if (!g.access.permissions.includes('bank')) return jsonError(403, 'Nie masz uprawnień do wyciągów bankowych')
    nextTx = typeof body.bank_transaction_id === 'string' && body.bank_transaction_id ? body.bank_transaction_id : null
    if (nextTx) {
      const { data: tx } = await supabase
        .from('bank_transactions')
        .select('id, bank_account_id')
        .eq('id', nextTx)
        .eq('company_id', companyId)
        .maybeSingle()
      // Operacja z rachunku ukrytego przed księgową: tak samo jak nieistniejąca
      if (!tx || (await txHiddenFromAccountant(companyId, g.access, tx.bank_account_id)))
        return jsonError(400, 'Ta operacja nie należy do tej firmy')
    }
    patch.bank_transaction_id = nextTx
  }

  if (!Object.keys(patch).length) return apiError(400, 'no_changes')
  patch.updated_at = new Date().toISOString()

  // Dokument razem z pokryciem operacji: dotychczasowej i nowej (także gdy zmieniła się kwota dokumentu)
  const { data, error } = await saveDocumentTx(id, companyId, patch, [prevTx, nextTx])
  if (error) return apiError(500, 'save_changes_failed')

  // Nowy rodzaj z plikiem: koszt / paragon → opis zakupu w Faktury → Zakupy, sprzedaż → szkic w Faktury → Sprzedaż (w tle)
  if (retype && doc.file_path) {
    if (retype === 'cost_invoice' || retype === 'receipt') {
      after(async () => {
        const { promotePhotoPurchase } = await import('@/lib/documents/photo-purchase')
        await promotePhotoPurchase(id).catch(e =>
          console.error('[documents] zmiana rodzaju – zakup', (e as Error).message),
        )
      })
    } else if (retype === 'sales_invoice' && !doc.sales_invoice_id) {
      after(async () => {
        const { draftPhotoSale } = await import('@/lib/documents/photo-review')
        await draftPhotoSale(id).catch(e =>
          console.error('[documents] zmiana rodzaju – sprzedaż', (e as Error).message),
        )
      })
    }
  }

  // Faktura ze zdjęcia: projekt wybrany w „Moje dokumenty” przechodzi na fakturę w Zakupach.
  // Faktura od pracownika (do opisu) dostaje go tylko jako podpowiedź — przypisuje fakturzystka.
  if ('project_id' in patch && doc.ksef_invoice_id) {
    const { data: inv } = await supabase
      .from('ksef_imported_invoices')
      .select('id, origin, description_status')
      .eq('id', doc.ksef_invoice_id)
      .maybeSingle()
    if (inv?.origin === 'photo') {
      const invPatch =
        inv.description_status === 'to_describe'
          ? { suggested_project_id: patch.project_id }
          : { project_id: patch.project_id, project_ai: false }
      await supabase.from('ksef_imported_invoices').update(invPatch).eq('id', inv.id)
    }
  }

  return NextResponse.json({ success: true, document: data })
}

/**
 * DELETE /api/documents/:id — usuwa dokument z „Moje dokumenty” (wpis i plik).
 * Informacja podatkowa od księgowej: gdy to ostatnia kopia, usuwa też utworzone z niej zobowiązania
 * (przypisane przelewy wracają do nierozliczonych).
 */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireRowCompanyAccess('documents', id, { permission: 'documents', ownOnly: true, write: true })
  if (g.error) return g.error
  const companyId = g.companyId
  if (!companyId) return apiError(400, 'document_not_in_company')
  after(() => checkCompanyIfClosed(companyId))
  const supabase = createServiceRoleClient()
  const { data: doc } = await supabase
    .from('documents')
    .select(
      'id, file_name, original_file_name, file_size, file_path, bank_transaction_id, verification_note, uploaded_by',
    )
    .eq('id', id)
    .single()
  if (!doc || !ownsRecord(g.access, doc.uploaded_by)) return apiError(404, 'not_found')

  // Zlecenie usunięcia pliku przed jakąkolwiek zmianą: bez niego plik mógłby zostać bez wiersza (audyt 360° A03)
  const files = await queueStoredFiles([doc.file_path])
  if (!files.queued) return apiError(503, 'delete_failed')

  // Zobowiązania z informacji podatkowej: tylko gdy nie zostaje inna kopia tego samego pliku
  let removedObligations = 0
  const fromTaxInfo =
    typeof doc.verification_note === 'string' && doc.verification_note.startsWith('Informacja podatkowa od księgowej')
  if (fromTaxInfo && doc.original_file_name) {
    const { count } = await supabase
      .from('documents')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', companyId)
      .eq('original_file_name', doc.original_file_name)
      .neq('id', id)
    if (!count && g.access.permissions.includes('finance')) {
      const { data: obs } = await supabase
        .from('tax_obligations')
        .select('id')
        .eq('company_id', companyId)
        .like('notes', `%(PDF: ${doc.original_file_name.slice(0, 120).replace(/[%_]/g, '')})%`)
      const ids = (obs ?? []).map(o => o.id)
      const failed = await deleteObligations(companyId, ids)
      if (failed) return jsonError(500, 'Nie udało się usunąć dokumentu')
      removedObligations = ids.length
    }
  }

  if (await deleteDocumentTx(id, companyId, doc.bank_transaction_id))
    return jsonError(500, 'Nie udało się usunąć dokumentu')
  // Plik razem z podglądem; zostaje, gdy wskazuje na niego jeszcze inny dokument (C-09)
  if (!doc.file_path || !(await storagePathInUse('documents', 'file_path', doc.file_path))) await files.run()
  return NextResponse.json({ success: true, removedObligations })
}
