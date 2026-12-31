import { noteSuperAdminReads } from '@/lib/auth/superadmin-audit'
import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireSuperAdminUser } from '@/lib/auth/company-access'
import { allRows } from '@/lib/supabase/fetch-all'

export const dynamic = 'force-dynamic'

const CHANNELS = ['whatsapp', 'app']
const ROUTES = ['akcja', 'regula', 'wzorzec', 'miska', 'nieznany_numer', 'superadmin', 'blad']
const STATUSES = ['ok', 'pending', 'error']

/**
 * GET /api/nimda/rozmowy-miska?days=7&channel=&route=&status=&company=&q=
 * Wszystkie pytania i odpowiedzi MiSKi (WhatsApp i czat w aplikacji) do testów – tylko superadmin.
 */
export async function GET(request: NextRequest) {
  const g = await requireSuperAdminUser()
  if (g.error) return g.error
  const sp = request.nextUrl.searchParams
  const days = Math.min(365, Math.max(1, Number(sp.get('days')) || 7))
  const since = new Date(Date.now() - days * 86_400_000).toISOString()
  const supabase = createServiceRoleClient()

  const { data: all, error } = await allRows(
    supabase
      .from('miska_conversations')
      .select('channel, route, status, company_id, company_name')
      .gte('created_at', since),
  )
  if (error) {
    if (error.code === 'PGRST205' || error.code === '42P01')
      return jsonError(503, 'Brak tabeli logu rozmów (migracja 088)')
    return apiError(500, 'database')
  }
  const rows = all ?? []
  const count = (key: 'channel' | 'route' | 'status') =>
    rows.reduce<Record<string, number>>((acc, r) => {
      const k = (r[key] as string | null) ?? 'brak'
      acc[k] = (acc[k] ?? 0) + 1
      return acc
    }, {})
  const companies = new Map<string, { id: string; name: string; count: number }>()
  for (const r of rows) {
    if (!r.company_id) continue
    const c = companies.get(r.company_id) ?? { id: r.company_id, name: r.company_name || 'firma', count: 0 }
    c.count++
    companies.set(r.company_id, c)
  }

  let q = supabase
    .from('miska_conversations')
    .select(
      'id, created_at, channel, company_id, company_name, user_id, user_name, phone, question, answer, route, intent, confidence, status, error, response_ms, has_media, invoice_id, model, input_tokens, output_tokens',
    )
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(Math.min(1000, Math.max(20, Number(sp.get('limit')) || 300)))
  const channel = sp.get('channel')
  if (channel && CHANNELS.includes(channel)) q = q.eq('channel', channel)
  const route = sp.get('route')
  if (route && ROUTES.includes(route)) q = q.eq('route', route)
  const status = sp.get('status')
  if (status && STATUSES.includes(status)) q = q.eq('status', status)
  const company = sp.get('company')
  if (company && /^[A-Za-z0-9_-]{1,80}$/.test(company)) q = q.eq('company_id', company)
  const text = sp.get('q')?.trim()
  if (text) {
    const safe = text.replace(/[%,()*]/g, ' ').slice(0, 100)
    q = q.or(`question.ilike.%${safe}%,answer.ilike.%${safe}%,intent.ilike.%${safe}%,user_name.ilike.%${safe}%`)
  }
  const { data: items, error: listErr } = await q
  if (listErr) return apiError(500, 'database')
  await noteSuperAdminReads(
    g.user,
    (items ?? []).map(i => i.company_id),
    'miska',
  )

  return NextResponse.json(
    {
      success: true,
      stats: { total: rows.length, channel: count('channel'), route: count('route'), status: count('status') },
      companies: [...companies.values()].sort((a, b) => b.count - a.count),
      items: items ?? [],
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
