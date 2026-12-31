import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { shareLinkExpired } from '@/lib/invoicing/share-link'
import { signedFileUrl } from '@/lib/invoicing/site-protocols-server'

export const dynamic = 'force-dynamic'

/**
 * GET /api/public/invoices/[token]/attachments/[attId] — protokół dołączony do faktury (plik),
 * pobierany z linku dla odbiorcy. Tylko załączniki typu „protokół” tej jednej faktury.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ token: string; attId: string }> }) {
  const { token, attId } = await params
  if (!token || token.length < 16 || !/^[0-9a-f-]{36}$/i.test(attId)) return apiError(404, 'invalid_link')
  const supabase = createServiceRoleClient()
  const { data: inv } = await supabase.from('sales_invoices').select('id, status, share_token_expires_at, issue_date, payment_status').eq('share_token', token).maybeSingle()
  if (!inv || inv.status === 'draft' || shareLinkExpired(inv)) return NextResponse.json({ error: 'Link wygasł albo jest nieprawidłowy' }, { status: 404 })
  const { data: att } = await supabase
    .from('sales_invoice_attachments')
    .select('id, file_name, storage_path')
    .eq('id', attId)
    .eq('invoice_id', inv.id)
    .eq('kind', 'work_protocol')
    .maybeSingle()
  if (!att) return apiError(404, 'file_not_found')
  const url = await signedFileUrl({ path: att.storage_path as string, name: att.file_name as string }, request.nextUrl.searchParams.get('download') === '1')
  if (!url) return apiError(500, 'file_open_failed')
  return NextResponse.redirect(url)
}
