import { NextRequest, NextResponse } from 'next/server'
import { filterAccessibleCompanyIds, requireUser } from '@/lib/auth/company-access'
import { apiError } from '@/lib/http/api-errors'
import { createServiceRoleClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

/** GET /api/companies/logos/[id]?v=… — miniatura logo firmy (WebP) do przełącznika firm. Tylko dla osób z tej firmy. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser()
  if (u.error) return u.error
  const { id } = await params
  if (!(await filterAccessibleCompanyIds(u.user, [id])).length) return apiError(404, 'not_found')
  const { data } = await createServiceRoleClient()
    .from('invoice_settings')
    .select('logo_data')
    .eq('company_id', id)
    .maybeSingle()
  const base64 = (data?.logo_data as string | null | undefined)?.split(',')[1]
  if (!base64) return apiError(404, 'not_found')
  try {
    const sharp = (await import('sharp')).default
    const out = await sharp(Buffer.from(base64, 'base64'), { failOn: 'none' })
      .rotate()
      .resize({ width: 360, height: 144, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 86 })
      .toBuffer()
    return new NextResponse(new Uint8Array(out), {
      // Adres ma wersję (?v=), więc przeglądarka tej osoby może trzymać miniaturę długo; bez pamięci pośredniej
      headers: {
        'Content-Type': 'image/webp',
        'Cache-Control': 'private, max-age=604800',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch (e) {
    console.error('[company-logo] thumbnail:', (e as Error).message)
    return apiError(404, 'not_found')
  }
}
