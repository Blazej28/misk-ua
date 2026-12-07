import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { prepareStagedUpload } from '@/lib/storage/upload-staging'

export const dynamic = 'force-dynamic'

/**
 * POST /api/uploads/prepare { company_id, file_name, size } → { path, token }
 * Podpisany adres, pod który przeglądarka wysyła duży plik (do 50 MB) prosto do Supabase Storage.
 * Potem do właściwego API (dokumenty, polisy) idzie tylko ścieżka pliku, więc nie obowiązuje limit 4,5 MB funkcji Vercel.
 */
export async function POST(request: NextRequest) {
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof b.company_id === 'string' ? b.company_id : null
  const g = await requireCompanyAccess(companyId)
  if (g.error) return g.error
  try {
    const r = await prepareStagedUpload(companyId!, String(b.file_name ?? 'plik'), Number(b.size ?? 0))
    if ('error' in r) return NextResponse.json({ error: r.error }, { status: 400 })
    return NextResponse.json(r)
  } catch (e) {
    console.error('[uploads/prepare]', e)
    return NextResponse.json({ error: 'Nie udało się przygotować wysyłki pliku' }, { status: 500 })
  }
}
