import crypto from 'crypto'
import { linkScanToRegister } from './register-server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { extendsSignedPdf, signedFileName, validSignatures, xmlSignsDocument } from './esign'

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
}): Promise<{ doc: Record<string, unknown>; review: boolean } | { error: string }> {
  const supabase = createServiceRoleClient()
  const { data: blob } = await supabase.storage.from(ESIGN_BUCKET).download(opts.path)
  if (!blob) return { error: 'Nie znaleziono wgranego pliku, spróbuj jeszcze raz' }
  const bytes = new Uint8Array(await blob.arrayBuffer())
  const { format, count } = validSignatures(bytes)
  // Plik z dwoma podpisami musi dotyczyć umowy firmy: PDF zaczyna się od pliku z jej podpisem, XML ma podpis pod tą
  // samą treścią. Gdy nie da się tego sprawdzić (błąd magazynu, inny format), umowa czeka na sprawdzenie przez
  // człowieka zamiast wejść jako podpisana (audyt 360, SEC-12).
  let verified = format === 'pdf' && !opts.source.e_signatures
  if (count >= Math.max(2, opts.minSignatures) && !verified) {
    const { data: src } = await supabase
      .from('attendance_worker_documents')
      .select('storage_path')
      .eq('id', opts.source.id)
      .maybeSingle()
    const prev = src?.storage_path
      ? await supabase.storage.from(ESIGN_BUCKET).download(src.storage_path as string)
      : { data: null }
    if (prev.data) {
      const before = new Uint8Array(await prev.data.arrayBuffer())
      if (format === 'xml') {
        const hashes = ['sha256', 'sha512', 'sha384', 'sha1'].map(a =>
          crypto.createHash(a).update(before).digest('base64'),
        )
        verified = xmlSignsDocument(before, hashes, bytes)
      } else if (validSignatures(before).format !== 'pdf') verified = false
      else if (extendsSignedPdf(before, bytes)) verified = true
      else {
        await supabase.storage.from(ESIGN_BUCKET).remove([opts.path])
        return {
          error:
            'To nie jest umowa pobrana z tej strony. Podpisz plik z podpisem firmy (przycisk „Pobierz”) i wgraj go bez zmian.',
        }
      }
    }
  }
  if (count < opts.minSignatures) {
    await supabase.storage.from(ESIGN_BUCKET).remove([opts.path])
    if (!format) return { error: 'To nie jest plik PDF ani XML z gov.pl. Wgraj plik pobrany po podpisaniu.' }
    if (!count)
      return {
        error:
          'W tym pliku nie ma podpisu elektronicznego. Po podpisaniu na gov.pl kliknij „Pobierz” i wgraj pobrany plik.',
      }
    return {
      error: `Plik ma ${count} ${count === 1 ? 'podpis' : 'podpisy'}, a powinien mieć co najmniej ${opts.minSignatures}. Podpisz plik pobrany z tej strony (ten z podpisem firmy), nie oryginał umowy.`,
    }
  }
  const review = count >= 2 && !verified
  const signedByBoth = count >= 2 && verified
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
  // Dwa podpisy = umowa podpisana i plik jest w programie (koniec przypomnień); jeden = dalej czeka na pracownika
  if (signedByBoth)
    await closeSignedContract({
      companyId: opts.source.company_id,
      workerId: opts.source.worker_id,
      documentId: data.id as string,
      sourceId: opts.source.id,
      userId: opts.createdBy,
    })
  else
    await supabase
      .from('attendance_workers')
      .update({
        contract_sign_status: 'to_sign',
        contract_sign_since: new Date().toISOString(),
        contract_sign_reminder_sent_at: null,
      })
      .eq('id', opts.source.worker_id)
      .eq('company_id', opts.source.company_id)
  return { doc: data, review }
}

/** Umowa podpisana przez obie strony: koniec pilnowania podpisu i status w rejestrze umów. */
export async function closeSignedContract(o: {
  companyId: string
  workerId: string
  documentId: string
  /** Wersja, z której powstał podpisany plik (umowa w rejestrze wskazuje na nią) */
  sourceId: string | null
  userId: string | null
}) {
  const supabase = createServiceRoleClient()
  await supabase
    .from('attendance_workers')
    .update({ contract_sign_status: 'scanned', contract_sign_since: new Date().toISOString() })
    .eq('id', o.workerId)
    .eq('company_id', o.companyId)
  // rejestr umów: umowa z tym plikiem (albo ostatnia czekająca) – podpisana Profilem Zaufanym przez obie strony
  const { data: row } = o.sourceId
    ? await supabase
        .from('hr_contract_register')
        .select('id')
        .eq('company_id', o.companyId)
        .eq('pdf_document_id', o.sourceId)
        .maybeSingle()
    : { data: null }
  await linkScanToRegister(supabase, {
    companyId: o.companyId,
    workerId: o.workerId,
    documentId: o.documentId,
    signed: true,
    userId: o.userId,
    rowId: (row?.id as string | undefined) ?? null,
  }).catch(() => null)
}
