import { NextRequest, NextResponse } from 'next/server'
import { CHANNELS, ROLE_CHOICES, canManage } from '@/lib/client-comm/core'
import { commGuard } from '@/lib/client-comm/guard'
import { db, getChannels, getTemplates, publicChannel } from '@/lib/client-comm/server'
import { CLIENT_WA_TEMPLATES } from '@/lib/client-comm/wa-templates'
import { monthStart } from '@/lib/client-comm/core'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { allRows } from '@/lib/supabase/fetch-all'

export const dynamic = 'force-dynamic'

/** GET – Ustawienia → Komunikacja z klientami: nadawcy, szablony, uprawnienia i koszty tej firmy. */
export async function GET(request: NextRequest) {
  const g = await commGuard(request.nextUrl.searchParams.get('company_id'), 'view')
  if (g.error) return g.error
  const [channels, templates] = await Promise.all([getChannels(g.companyId), getTemplates(g.companyId)])
  const { data: month } = await allRows(
    db()
      .from('customer_messages')
      .select('channel, mode, cost, direction, status')
      .eq('company_id', g.companyId)
      .gte('created_at', monthStart()),
  )
  const usage = Object.fromEntries(CHANNELS.map(c => [c, { api: 0, manual: 0, inbound: 0, cost: 0 }]))
  for (const m of month ?? []) {
    const u = usage[m.channel as string]
    if (!u) continue
    if (m.direction === 'in') u.inbound++
    else if (m.mode === 'manual') u.manual++
    else if (m.status !== 'pending_approval' && m.status !== 'rejected') {
      u.api++
      u.cost += Number(m.cost ?? 0)
    }
  }
  const appId = process.env.NEXT_PUBLIC_META_APP_ID
  const configId = process.env.NEXT_PUBLIC_META_ES_CONFIG_ID
  return NextResponse.json(
    {
      settings: g.settings,
      channels: {
        whatsapp: publicChannel(channels.whatsapp),
        sms: publicChannel(channels.sms),
        email: publicChannel(channels.email),
      },
      templates,
      usage,
      canManage: canManage(g.role),
      canSend: !g.isSuperAdmin,
      embeddedSignup: appId && configId ? { appId, configId } : null,
      waTemplates: CLIENT_WA_TEMPLATES,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

const price = (v: unknown) => {
  const n = Number(String(v ?? '').replace(',', '.'))
  return Number.isFinite(n) && n >= 0 && n < 1000 ? Math.round(n * 10000) / 10000 : null
}

/** PUT – uprawnienia, adres odpowiedzi e-mail, stawki i limit (tylko Właściciel/Administrator). */
export async function PUT(request: NextRequest) {
  const b = await request.json().catch(() => ({}))
  const g = await commGuard(b.company_id, 'manage')
  if (g.error) return g.error
  const roles = Array.isArray(b.allowed_roles)
    ? b.allowed_roles.filter((r: unknown) => (ROLE_CHOICES as readonly string[]).includes(String(r)))
    : g.settings.allowed_roles
  const email =
    typeof b.reply_to_email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(b.reply_to_email.trim())
      ? b.reply_to_email.trim().toLowerCase()
      : null
  const row = {
    company_id: g.companyId,
    allowed_roles: ['company_owner', ...roles.filter((r: string) => r !== 'company_owner')],
    reply_to_email: email,
    email_sender_name: typeof b.email_sender_name === 'string' ? b.email_sender_name.trim().slice(0, 80) || null : null,
    price_sms: price(b.price_sms) ?? g.settings.price_sms,
    price_wa: price(b.price_wa) ?? g.settings.price_wa,
    price_wa_template: price(b.price_wa_template) ?? g.settings.price_wa_template,
    monthly_limit: Math.max(0, Math.min(1_000_000, Math.floor(Number(b.monthly_limit) || 0))),
    updated_by: g.user.id,
    updated_at: new Date().toISOString(),
  }
  const { error } = await db().from('customer_comm_settings').upsert(row, { onConflict: 'company_id' })
  if (error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  return NextResponse.json({ ok: true })
}
