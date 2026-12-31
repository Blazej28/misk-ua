import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireWriterContract } from '@/lib/invoicing/site-protocols-server'
import { CONTRACTS_BUCKET } from '@/lib/invoicing/contracts'

export const dynamic = 'force-dynamic'

/**
 * GET /api/protokolant/contracts/[id] — podgląd pliku umowy z projektu przypisanego protokolantowi.
 * Tylko odczyt: krótkotrwały link do pliku. Protokolant nie ma żadnej trasy do zmiany umów.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const c = await requireWriterContract(id)
  if ('error' in c) return c.error
  if (!c.storage_path) return NextResponse.json({ error: 'Ta umowa nie ma pliku' }, { status: 404 })
  const { data, error } = await createServiceRoleClient()
    .storage.from(CONTRACTS_BUCKET)
    .createSignedUrl(c.storage_path, 120)
  if (error || !data) return apiError(500, 'file_open_failed')
  return NextResponse.redirect(data.signedUrl, { headers: { 'Cache-Control': 'no-store' } })
}
