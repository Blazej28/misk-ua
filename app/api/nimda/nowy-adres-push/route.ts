import { NextResponse } from 'next/server'
import { requireSuperAdminUser } from '@/lib/auth/company-access'
import { sendPushToAll } from '@/lib/push/send'
import { NEW_ADDRESS } from '@/lib/pwa/new-address'

export const dynamic = 'force-dynamic'

/**
 * POST /api/nimda/nowy-adres-push – tylko superadmin.
 * Jednorazowe powiadomienie push do wszystkich urządzeń: prośba o przeinstalowanie aplikacji z mojasuperksiegowa.pl.
 * Dociera też do starej aplikacji (z poprzedniego adresu) – kliknięcie otwiera kartę instalacji w Integracjach.
 */
export async function POST() {
  const g = await requireSuperAdminUser()
  if (g.error) return g.error
  const r = await sendPushToAll({
    title: NEW_ADDRESS.pushTitle,
    body: NEW_ADDRESS.pushBody,
    url: '/integrations',
    tag: 'miska-nowy-adres',
  })
  return NextResponse.json({ success: true, ...r })
}
