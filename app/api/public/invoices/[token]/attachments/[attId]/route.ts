import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { signedFileUrl } from '@/lib/invoicing/site-protocols-server'

export const dynamic = 'force-dynamic'

/**
 * GET /api/public/invoices/[token]/attachments/[attId] — protokół dołączony do faktury (plik),
 * pobierany z linku dla odbiorcy. Tylko załączniki typu „protokół” tej jednej faktury.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ token: string; attId: string }> }) {
  const { token, attId } = await params
  if (!token || token.length < 16 || !/^[0-9a-f-]{36}$/i.test(attId)) return NextResponse.json({ error: 'Nieprawidłowy link' }, { status: 404 })
  const supabase = createServiceRoleClient()
  const { data: inv } = await supabase.from('sales_invoices').select('id, status').eq('share_token', token).maybeSingle()
  if (!inv || inv.status === 'draft') return NextResponse.json({ error: 'Link wygasł albo jest nieprawidłowy' }, { status: 404 })
  const { data: att } = await supabase
    .from('sales_invoice_attachments')
    .select('id, file_name, storage_path')
    .eq('id', attId)
    .eq('invoice_id', inv.id)
    .eq('kind', 'work_protocol')
    .maybeSingle()
  if (!att) return NextResponse.json({ error: 'Nie znaleziono pliku' }, { status: 404 })
  const url = await signedFileUrl({ path: att.storage_path as string, name: att.file_name as string }, request.nextUrl.searchParams.get('download') === '1')
  if (!url) return NextResponse.json({ error: 'Nie udało się otworzyć pliku' }, { status: 500 })
  return NextResponse.redirect(url)
}
