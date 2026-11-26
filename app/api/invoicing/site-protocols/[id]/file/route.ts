import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyProtocol, signedFileUrl } from '@/lib/invoicing/site-protocols-server'

export const dynamic = 'force-dynamic'

/** GET /api/invoicing/site-protocols/[id]/file[?download=1] — podpisany skan protokołu (podgląd w firmie). */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const a = await requireCompanyProtocol(id)
  if ('error' in a) return a.error
  if (!a.protocol.signed_file || a.protocol.status === 'draft') return NextResponse.json({ error: 'Brak pliku' }, { status: 404 })
  const url = await signedFileUrl(a.protocol.signed_file, request.nextUrl.searchParams.get('download') === '1')
  if (!url) return NextResponse.json({ error: 'Nie udało się otworzyć pliku' }, { status: 500 })
  return NextResponse.redirect(url)
}
