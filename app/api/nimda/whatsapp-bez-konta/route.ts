import { NextRequest, NextResponse } from 'next/server'
import { apiError } from '@/lib/http/api-errors'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireSuperAdminUser } from '@/lib/auth/company-access'
import { phoneVariants } from '@/lib/phone'
import { groupGuestLeads, leadDigits, type GuestLogRow } from '@/lib/whatsapp/guest-leads-core'

export const dynamic = 'force-dynamic'

/**
 * GET /api/nimda/whatsapp-bez-konta?days=30
 * Kto bez konta pisał do MiSKi na WhatsAppie: numer, nazwa z WhatsAppa, pytania (o przepisy i o program),
 * daty i czy numer ma już konto – tylko superadmin.
 */
export async function GET(request: NextRequest) {
  const g = await requireSuperAdminUser()
  if (g.error) return g.error
  const days = Math.min(365, Math.max(1, Number(request.nextUrl.searchParams.get('days')) || 30))
  const since = new Date(Date.now() - days * 86_400_000).toISOString()
  const db = createServiceRoleClient()

  const { data, error } = await db
    .from('miska_conversations')
    .select('created_at, phone, question, answer, intent')
    .eq('channel', 'whatsapp')
    .eq('route', 'nieznany_numer')
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(1000)
  if (error) return apiError(500, 'database')
  const rows = (data ?? []) as GuestLogRow[]

  const digits = [...new Set(rows.map(r => (r.phone ? leadDigits(r.phone) : '')).filter(Boolean))]
  const variants = [...new Set(digits.flatMap(d => phoneVariants(`+${d}`)))]
  const names = new Map<string, string>()
  const withAccount = new Set<string>()
  for (let i = 0; i < variants.length; i += 300) {
    const chunk = variants.slice(i, i + 300)
    const [msgs, users] = await Promise.all([
      db
        .from('whatsapp_messages')
        .select('user_phone, contact:raw_payload->>contactName, created_at')
        .in('user_phone', chunk)
        .eq('direction', 'incoming')
        .not('raw_payload->>contactName', 'is', null)
        .order('created_at', { ascending: false })
        .limit(1000),
      db.from('users').select('phone').in('phone', chunk),
    ])
    // Nazwa, którą osoba ma ustawioną w WhatsAppie (z webhooka Meta)
    for (const m of (msgs.data ?? []) as unknown as { user_phone: string | null; contact: string | null }[]) {
      if (!m.user_phone || !m.contact) continue
      const k = leadDigits(m.user_phone)
      if (!names.has(k)) names.set(k, String(m.contact).slice(0, 80))
    }
    for (const u of (users.data ?? []) as { phone: string | null }[]) if (u.phone) withAccount.add(leadDigits(u.phone))
  }

  const leads = groupGuestLeads(rows, names, withAccount)
  return NextResponse.json(
    {
      success: true,
      stats: {
        people: leads.length,
        messages: rows.length,
        law_questions: leads.reduce((s, l) => s + l.law_questions, 0),
        with_account: leads.filter(l => l.hasAccount).length,
      },
      leads,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
