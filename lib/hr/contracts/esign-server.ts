import crypto from 'crypto'
import { linkScanToRegister } from './register-server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { countSignatures, signedFileName } from './esign'

export const ESIGN_BUCKET = 'invoice-attachments'
export const ESIGN_DOC_COLUMNS =
  'id, worker_id, name, kind, mime_type, size_bytes, signed, e_signatures, signed_from_id, share_token, share_expires_at, created_at'

export type SourceDoc = { id: string; company_id: string; worker_id: string; name: string; e_signatures: number | null }

export const newShareToken = () => crypto.randomBytes(24).toString('base64url')

/**
 * Zapisuje wgrany (już w magazynie) plik podpisany Profilem Zaufanym jako nową wersję umowy.
 * Sprawdza, ile podpisów ma plik; za mało → plik jest usuwany i wraca komunikat dla użytkownika.
 * Obie wersje (1 podpis i 2 podpisy) zostają w kartotece, każdą można usunąć ręcznie.
 */
export async function saveSignedVersion(opts: {
  source: SourceDoc
  path: string
  fileName: string
  mimeType: string | null
  size: number
  createdBy: string | null
  minSignatures: number
}): Promise<{ doc: Record<string, unknown> } | { error: string }> {
  const supabase = createServiceRoleClient()
  const { data: blob } = await supabase.storage.from(ESIGN_BUCKET).download(opts.path)
  if (!blob) return { error: 'Nie znaleziono wgranego pliku, spróbuj jeszcze raz' }
  const { format, count } = countSignatures(new Uint8Array(await blob.arrayBuffer()))
  if (count < opts.minSignatures) {
    await supabase.storage.from(ESIGN_BUCKET).remove([opts.path])
    if (!format) return { error: 'To nie jest plik PDF ani XML z gov.pl. Wgraj plik pobrany po podpisaniu.' }
    if (!count)
      return { error: 'W tym pliku nie ma podpisu elektronicznego. Po podpisaniu na gov.pl kliknij „Pobierz” i wgraj pobrany plik.' }
    return {
      error: `Plik ma ${count} ${count === 1 ? 'podpis' : 'podpisy'}, a powinien mieć co najmniej ${opts.minSignatures}. Podpisz plik pobrany z tej strony (ten z podpisem firmy), nie oryginał umowy.`,
    }
  }
  const signedByBoth = count >= 2
  const { data, error } = await supabase
    .from('attendance_worker_documents')
    .insert({
      company_id: opts.source.company_id,
      worker_id: opts.source.worker_id,
      name: signedFileName(opts.source.name, opts.fileName, count),
      kind: 'contract',
      storage_path: opts.path,
      mime_type: opts.mimeType?.slice(0, 100) || (format === 'xml' ? 'application/xml' : 'application/pdf'),
      size_bytes: opts.size || null,
      signed: signedByBoth,
      e_signatures: Math.min(count, 9),
      signed_from_id: opts.source.id,
      created_by: opts.createdBy,
    })
    .select(ESIGN_DOC_COLUMNS)
    .single()
  if (error || !data) return { error: 'Nie udało się zapisać podpisanej umowy' }
  const now = new Date().toISOString()
  // Dwa podpisy = umowa podpisana i plik jest w programie (koniec przypomnień); jeden = dalej czeka na pracownika
  await supabase
    .from('attendance_workers')
    .update(
      signedByBoth
        ? { contract_sign_status: 'scanned', contract_sign_since: now }
        : { contract_sign_status: 'to_sign', contract_sign_since: now, contract_sign_reminder_sent_at: null },
    )
    .eq('id', opts.source.worker_id)
    .eq('company_id', opts.source.company_id)
  // rejestr umów: umowa z tym plikiem (albo ostatnia czekająca) – podpisana Profilem Zaufanym przez obie strony
  if (signedByBoth) {
    const { data: row } = await supabase
      .from('hr_contract_register')
      .select('id')
      .eq('company_id', opts.source.company_id)
      .eq('pdf_document_id', opts.source.id)
      .maybeSingle()
    await linkScanToRegister(supabase, {
      companyId: opts.source.company_id,
      workerId: opts.source.worker_id,
      documentId: data.id as string,
      signed: true,
      userId: opts.createdBy,
      rowId: (row?.id as string | undefined) ?? null,
    }).catch(() => null)
  }
  return { doc: data }
}
