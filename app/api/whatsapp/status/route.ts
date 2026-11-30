import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { metaConfigured, metaPhoneHealth } from '@/lib/whatsapp/meta'

export const dynamic = 'force-dynamic'

/**
 * Status integracji WhatsApp dla strony Integracje.
 * Numer MiSKI jest wspólny dla wszystkich firm, więc „Połączono" znaczy:
 * konfiguracja Meta jest ustawiona i Meta potwierdza, że numer działa (sprawdzane na żywo, cache 5 min).
 * Dodatkowo zwracamy datę ostatniej wiadomości WhatsApp tej firmy.
 */
export async function GET(request: NextRequest) {
  const companyId = new URL(request.url).searchParams.get('company_id')
  const g = await requireCompanyAccess(companyId)
  if (g.error) return g.error

  if (!metaConfigured()) return NextResponse.json({ status: 'disconnected', reason: 'Brak konfiguracji Meta' })

  const health = await metaPhoneHealth()
  const supabase = createServiceRoleClient()
  const { data: last } = await supabase
    .from('whatsapp_messages')
    .select('created_at')
    .eq('company_id', companyId!)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  return NextResponse.json({
    status: health.ok ? 'connected' : 'error',
    displayNumber: health.displayNumber ?? null,
    verifiedName: health.verifiedName ?? null,
    qualityRating: health.qualityRating ?? null,
    lastMessageAt: (last as { created_at?: string } | null)?.created_at ?? null,
    checkedAt: new Date().toISOString(),
    ...(health.ok ? {} : { reason: health.error }),
  })
}
