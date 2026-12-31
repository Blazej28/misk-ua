import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { get } from '@vercel/blob'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireRowCompanyAccess } from '@/lib/auth/company-access'
import { FILES_ROUTE_PREFIX, isSafeBlobPath } from '@/lib/storage/private-blob'
import { buildPolicyBundle, ascii, type BundlePart } from '@/lib/insurance/bundle'

/**
 * GET /api/insurance-policies/bundle?id=<polisa>
 * Jeden PDF z polisą i potwierdzeniem płatności (do pokazania np. zamawiającemu w umowie o wykonawstwo).
 */
export const dynamic = 'force-dynamic'
export const maxDuration = 60

async function readPart(url: string | null | undefined, companyId: string, label: string): Promise<BundlePart | null> {
  if (!url || !url.startsWith(FILES_ROUTE_PREFIX)) return null
  const pathname = url.slice(FILES_ROUTE_PREFIX.length)
  if (!isSafeBlobPath(pathname) || !pathname.startsWith(`documents/${companyId}/`)) return null
  const file = await get(pathname, { access: 'private' }).catch(() => null)
  if (!file || file.statusCode !== 200) return null
  const bytes = new Uint8Array(await new Response(file.stream).arrayBuffer())
  return { label, bytes, mime: file.blob.contentType || 'application/octet-stream' }
}

export async function GET(request: NextRequest) {
  const id = new URL(request.url).searchParams.get('id')
  const g = await requireRowCompanyAccess('insurance_policies', id, { view: 'fleet', module: 'insurance' })
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const { data: p } = await supabase
    .from('insurance_policies')
    .select('company_id, policy_number, document_url, payment_confirmation_url')
    .eq('id', id)
    .maybeSingle()
  if (!p) return apiError(404, 'not_found')

  const parts = (
    await Promise.all([
      readPart(p.document_url, p.company_id, 'Polisa'),
      readPart(p.payment_confirmation_url, p.company_id, 'Potwierdzenie platnosci'),
    ])
  ).filter((x): x is BundlePart => !!x)
  if (!parts.length) return NextResponse.json({ error: 'Polisa nie ma dołączonych plików' }, { status: 404 })

  const pdf = await buildPolicyBundle(parts)
  const name = `polisa-${ascii(p.policy_number).replace(/[^A-Za-z0-9._-]+/g, '_') || 'dokumenty'}-z-potwierdzeniem.pdf`
  return new NextResponse(Buffer.from(pdf), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${name}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
