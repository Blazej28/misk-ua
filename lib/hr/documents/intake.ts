import crypto from 'crypto'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { readHrDocument, HR_CONTRACT_TYPES } from '@/lib/hr/contracts/ai'
import { isExtraKind } from './kinds'
import { extraFields } from './server'
import { proposalOf, sanitizeReading } from './privacy'
import { pickWorker, nameFromCaption } from './intake-core'
import { DT } from './docs-texts'
import { allRows } from '@/lib/supabase/fetch-all'

/**
 * Dokument pracownika przysłany WhatsAppem (badania, szkolenie BHP, uprawnienia, certyfikat):
 * odczyt AI (OCR) → dopasowanie osoby z kartoteki → zapis w jej „Dokumentach dodatkowych”
 * ze statusem „do zatwierdzenia”. Dane medyczne nie są zapisywane (privacy.ts).
 */
const BUCKET = 'invoice-attachments'
export const INTAKE_TYPES = HR_CONTRACT_TYPES

const safeName = (name: string) =>
  name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\w.-]+/g, '_')
    .slice(-120) || 'dokument.pdf'

export type IntakeResult =
  | { ok: true; documentId: string; workerName: string; kind: string; validUntil: string | null; pending: boolean }
  | { ok: false; reason: 'unsupported' | 'no_worker' | 'failed'; name?: string | null }

export async function intakeWorkerDocument(opts: {
  companyId: string
  companyName: string
  userId: string
  bytes: Uint8Array
  mime: string
  fileName: string
  caption: string
  source: 'whatsapp' | 'panel'
}): Promise<IntakeResult> {
  if (!INTAKE_TYPES.includes(opts.mime)) return { ok: false, reason: 'unsupported' }
  const supabase = createServiceRoleClient()
  const [reading, { data: workers }] = await Promise.all([
    readHrDocument({ bytes: opts.bytes, mime: opts.mime, company: opts.companyName, companyId: opts.companyId }),
    allRows(
      supabase
        .from('attendance_workers')
        .select('id, first_name, last_name')
        .eq('company_id', opts.companyId)
        .is('archived_at', null),
    ),
  ])
  const hit = pickWorker(opts.caption, reading, workers ?? [])
  if (!hit)
    return {
      ok: false,
      reason: 'no_worker',
      name:
        nameFromCaption(opts.caption, DT.wa.hint) ??
        ([reading.first_name, reading.last_name].filter(Boolean).join(' ') || null),
    }
  const w = hit.worker
  const path = `hr/${opts.companyId}/${w.id}/${crypto.randomUUID().slice(0, 8)}/${safeName(opts.fileName)}`
  const { error: upErr } = await supabase.storage
    .from(BUCKET)
    .upload(path, opts.bytes, { contentType: opts.mime, upsert: false })
  if (upErr) {
    console.error('[hr-intake] upload:', upErr.message)
    return { ok: false, reason: 'failed' }
  }
  const kind = reading.ok ? reading.doc_kind : 'other'
  const clean = sanitizeReading(kind, {
    summary: reading.ok ? reading.summary : null,
    actions: reading.ok ? reading.actions : [],
  })
  const pending = isExtraKind(kind) || kind === 'other'
  const { data, error } = await supabase
    .from('attendance_worker_documents')
    .insert({
      company_id: opts.companyId,
      worker_id: w.id,
      name: opts.fileName.slice(0, 200),
      kind,
      storage_path: path,
      mime_type: opts.mime,
      size_bytes: opts.bytes.byteLength,
      created_by: opts.userId,
      ai_summary: clean.summary,
      ai_actions: clean.actions.length ? clean.actions : null,
      source: opts.source,
      review_status: pending ? 'pending' : 'approved',
      ai_proposal: reading.ok ? proposalOf(reading) : null,
      ...(reading.ok ? extraFields(reading as unknown as Record<string, unknown>) : {}),
    })
    .select('id, valid_until')
    .single()
  if (error || !data) {
    console.error('[hr-intake] insert:', error?.message)
    await supabase.storage.from(BUCKET).remove([path])
    return { ok: false, reason: 'failed' }
  }
  return {
    ok: true,
    documentId: data.id as string,
    workerName: `${w.first_name} ${w.last_name}`,
    kind,
    validUntil: (data.valid_until as string | null) ?? null,
    pending,
  }
}
