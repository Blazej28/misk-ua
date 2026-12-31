import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { ipRateLimited } from '@/lib/security/ip-rate-limit'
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
  // „Tylko podgląd” nie wysyła plików; limit adresów na osobę (przegląd 15.12, C-9)
  const g = await requireCompanyAccess(companyId, { write: true })
  if (g.error) return g.error
  if (await ipRateLimited(`upload-prepare:${g.access.user.id}`, request.headers, 300, 60 * 60 * 1000))
    return NextResponse.json({ error: 'Za dużo plików w krótkim czasie. Spróbuj za kilka minut.' }, { status: 429 })
  try {
    const r = await prepareStagedUpload(
      companyId!,
      String(b.file_name ?? 'plik'),
      Number(b.size ?? 0),
      g.access.user.id,
    )
    if ('error' in r) return NextResponse.json({ error: r.error }, { status: 400 })
    return NextResponse.json(r)
  } catch (e) {
    console.error('[uploads/prepare]', e)
    return NextResponse.json({ error: 'Nie udało się przygotować wysyłki pliku' }, { status: 500 })
  }
}
