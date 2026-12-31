import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'

export const dynamic = 'force-dynamic'

const BUCKET = 'invoice-attachments'

/** Zapasowa nazwa do pobrania bez polskich znaków (Supabase koduje inne znaki jak w adresie URL). */
function asciiName(name: string): string {
  const n = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ł/g, 'l')
    .replace(/Ł/g, 'L')
    .replace(/[^\w .()-]+/g, '_')
    .trim()
  return n || 'zalacznik'
}

async function load(attId: string) {
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from('sales_invoice_attachments')
    .select('id, company_id, file_name, storage_path')
    .eq('id', attId)
    .maybeSingle()
  return data
}

/** GET /api/invoicing/attachments/[attId] — przekierowanie na krótkotrwały link do pliku. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ attId: string }> }) {
  const { attId } = await params
  const a = await load(attId)
  if (!a) return apiError(404, 'file_not_found')
  const g = await guardCompany(a.company_id)
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const download = request.nextUrl.searchParams.get('download') === '1'
  const { data, error } = await supabase.storage
    .from(BUCKET)
    .createSignedUrl(a.storage_path, 120, download ? { download: asciiName(a.file_name) } : undefined)
  if (error || !data) return dbError(error?.message ?? 'Nie udało się otworzyć pliku')
  return NextResponse.redirect(data.signedUrl)
}

/** DELETE /api/invoicing/attachments/[attId] */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ attId: string }> }) {
  const { attId } = await params
  const a = await load(attId)
  if (!a) return apiError(404, 'file_not_found')
  const g = await guardCompany(a.company_id, 'invoices', undefined, undefined, true)
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  await supabase.storage.from(BUCKET).remove([a.storage_path])
  const { error } = await supabase.from('sales_invoice_attachments').delete().eq('id', attId)
  if (error) return dbError(error.message)
  return NextResponse.json({ ok: true })
}
