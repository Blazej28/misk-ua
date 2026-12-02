/** Przetargi: pliki dodane przez firmę do przetargu (SWZ, przedmiar, formularze), trzymane przy oznaczeniu firmy. */
import type { SupabaseClient } from '@supabase/supabase-js'

export const TENDER_FILES_BUCKET = 'invoice-attachments'
export const TENDER_FILE_MAX_BYTES = 30 * 1024 * 1024
export const TENDER_FILES_MAX = 40

export interface TenderAttachment {
  path: string
  name: string
  mime: string | null
  size: number
  added_at: string
}

export const tenderFilesPrefix = (companyId: string, tenderId: string) => `${companyId}/tenders/${tenderId}/`

export async function loadTenderMark(db: SupabaseClient, companyId: string, tenderId: string) {
  const { data } = await db.from('public_tender_marks').select('status, offer_id, files').eq('company_id', companyId).eq('tender_id', tenderId).maybeSingle()
  return data as { status: 'watch' | 'bid' | 'hidden'; offer_id: string | null; files: TenderAttachment[] | null } | null
}

/** Zapisuje listę plików; przetarg bez oznaczenia (albo ukryty) dostaje „Obserwuj”. */
export async function saveTenderFiles(db: SupabaseClient, companyId: string, tenderId: string, files: TenderAttachment[], userId: string) {
  const cur = await loadTenderMark(db, companyId, tenderId)
  const status = cur && cur.status !== 'hidden' ? cur.status : 'watch'
  return db
    .from('public_tender_marks')
    .upsert({ company_id: companyId, tender_id: tenderId, status, files, created_by: userId, updated_at: new Date().toISOString() }, { onConflict: 'company_id,tender_id' })
}
