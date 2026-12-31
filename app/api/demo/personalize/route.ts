import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireDemoOwner } from '@/lib/demo/api'
import { requireUser } from '@/lib/auth/company-access'
import { cleanDisabledModules } from '@/lib/modules'
import { EXISTING_FEATURES, MISSING_FEATURES, isMissingId, modulesFor } from '@/lib/demo/personalize'
import { normalizeHex } from '@/lib/brand-color'

export const dynamic = 'force-dynamic'

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const ids = (v: unknown, allowed: string[]) =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && allowed.includes(x)))] : []

/**
 * POST /api/demo/personalize { company_id, needs, features[], missing[], color, colorWords }
 * Włącza w firmie demo moduły wybranych funkcji, ustawia kolor firmy i zapisuje prośbę przy leadzie
 * (to, czego jeszcze nie ma, trafia do zespołu jako „do stworzenia”).
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const u = await requireUser()
  if (u.error) return u.error
  const g = await requireDemoOwner(u.user.id, body.company_id)
  if ('error' in g) return g.error
  const companyId = body.company_id as string

  const needs = str(body.needs, 3000)
  const features = ids(
    body.features,
    EXISTING_FEATURES.map(f => f.id),
  )
  const missing = ids(
    body.missing,
    MISSING_FEATURES.map(f => f.id),
  )
  const color = body.color === null || body.color === undefined || body.color === '' ? null : normalizeHex(body.color)
  if (body.color && !color) return NextResponse.json({ error: 'Nieprawidłowy kolor' }, { status: 400 })
  const colorWords = str(body.colorWords, 200)
  if (!needs && !features.length && !color)
    return NextResponse.json({ error: 'Opisz, czego potrzebujesz, albo wybierz kolor' }, { status: 400 })

  const supabase = createServiceRoleClient()
  const { data: c } = await supabase
    .from('companies')
    .select('disabled_modules, demo_wishlist')
    .eq('id', companyId)
    .maybeSingle()
  const prevWish = ((c as { demo_wishlist?: unknown } | null)?.demo_wishlist ?? []) as unknown[]
  const wishlist = [...new Set([...(Array.isArray(prevWish) ? prevWish.filter(isMissingId) : []), ...missing])]
  const enable = modulesFor(features)
  const disabled = cleanDisabledModules(
    ((c as { disabled_modules?: string[] | null } | null)?.disabled_modules ?? []).filter(
      m => !(enable as string[]).includes(m),
    ),
  )
  const patch: Record<string, unknown> = {
    disabled_modules: disabled,
    demo_wishlist: wishlist,
    updated_at: new Date().toISOString(),
  }
  if (color) patch.brand_color = color
  const { error } = await supabase.from('companies').update(patch).eq('id', companyId)
  if (error) {
    console.error('[demo/personalize]', error.message)
    return NextResponse.json({ error: 'Nie udało się zapisać. Spróbuj ponownie.' }, { status: 500 })
  }

  // Prośba trafia do leada (panel admina → Leady demo)
  const entry = {
    at: new Date().toISOString(),
    company_id: companyId,
    needs,
    features,
    enabled_modules: enable,
    missing,
    color,
    color_words: colorWords || null,
  }
  const { data: lead } = await supabase
    .from('demo_leads')
    .select('id, personalization')
    .eq('user_id', g.userId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (lead) {
    const prev = Array.isArray((lead as { personalization?: unknown }).personalization)
      ? (lead as { personalization: unknown[] }).personalization
      : []
    const { error: le } = await supabase
      .from('demo_leads')
      .update({ personalization: [...prev, entry].slice(-20), last_seen_at: new Date().toISOString() })
      .eq('id', (lead as { id: string }).id)
    if (le) console.error('[demo/personalize] lead', le.message)
  }

  return NextResponse.json({ success: true, enabledModules: enable, color, wishlist })
}

/** GET /api/demo/personalize?company_id=… — funkcje „napiszemy dla Ciebie” zapisane w firmie demo (do menu). */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const u = await requireUser()
  if (u.error) return u.error
  const g = await requireDemoOwner(u.user.id, companyId)
  if ('error' in g) return g.error
  const { data } = await createServiceRoleClient()
    .from('companies')
    .select('demo_wishlist')
    .eq('id', companyId!)
    .maybeSingle()
  const w = (data as { demo_wishlist?: unknown } | null)?.demo_wishlist
  return NextResponse.json(
    { success: true, wishlist: Array.isArray(w) ? w.filter(isMissingId) : [] },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
