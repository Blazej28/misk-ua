import { NextRequest, NextResponse } from 'next/server'
import { get } from '@vercel/blob'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireCompanyAccess } from '@/lib/auth/company-access'
import { NOTICE_MAX_BYTES, analyzeNotice } from '@/lib/inspections/notice'
import { hiddenHrDocumentIds } from '@/lib/documents/hr-only'
import { IS } from '@/lib/inspections/texts'
import { todayInCountry } from '@/lib/today'

export const dynamic = 'force-dynamic'
export const maxDuration = 90

/**
 * POST /api/kontrole/analiza { company_id, document_id?, text? } – MiSKa czyta pismo albo maila o kontroli
 * (dokument z Moich dokumentów – także świeżo wgrany – albo wklejona treść) i proponuje rodzaj, okres i dokumenty.
 * Nic nie zapisuje; kontrolę zakłada potem POST /api/kontrole.
 */
export async function POST(request: NextRequest) {
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof b.company_id === 'string' ? b.company_id : null
  const g = await requireCompanyAccess(companyId, { permission: 'documents', write: false })
  if (g.error) return g.error
  const text = typeof b.text === 'string' ? b.text.trim().slice(0, 30000) : ''
  const docId = typeof b.document_id === 'string' && /^[0-9a-f-]{36}$/i.test(b.document_id) ? b.document_id : null
  let file: { bytes: Uint8Array; mime: string } | null = null
  let fileName: string | null = null
  if (docId) {
    const { data: d } = await createServiceRoleClient()
      .from('documents')
      .select('id, file_path, file_url, mime_type, original_file_name, file_name, description')
      .eq('id', docId)
      .eq('company_id', companyId!)
      .maybeSingle()
    if (!d || (await hiddenHrDocumentIds(g.access, companyId!)).has(docId)) return jsonError(404, IS.notFound)
    fileName = (d.original_file_name || d.file_name || d.description || null) as string | null
    const p =
      (d.file_path as string | null) ||
      ((d.file_url as string | null)?.startsWith('/api/files/')
        ? (d.file_url as string).slice('/api/files/'.length)
        : null)
    if (p) {
      const f = await get(p, { access: 'private' }).catch(() => null)
      if (f && f.statusCode === 200 && f.stream) {
        const bytes = new Uint8Array(await new Response(f.stream).arrayBuffer())
        if (bytes.length > NOTICE_MAX_BYTES) return jsonError(400, IS.noticeTooBig)
        file = { bytes, mime: String(d.mime_type || f.blob.contentType || '') }
      }
    }
  }
  if (!file && !text) return jsonError(400, IS.noticeEmpty)
  const { proposal, ai } = await analyzeNotice({
    companyId: companyId!,
    userId: g.access.user.id,
    today: todayInCountry(),
    file,
    text,
    fileName,
  })
  return NextResponse.json({ proposal, ai, document_id: docId })
}
