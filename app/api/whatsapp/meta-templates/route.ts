import { NextResponse } from 'next/server'
import { requireSuperAdminUser } from '@/lib/auth/company-access'
import { metaCreateTemplate, metaListTemplates } from '@/lib/whatsapp/meta'
import { templateCreatePayload, WA_TEMPLATES, type WaTemplateDef } from '@/lib/whatsapp/templates'

export const dynamic = 'force-dynamic'

/**
 * Szablony WhatsApp MiSKi (tylko superadmin).
 * GET – status naszych szablonów w Meta (APPROVED / PENDING / REJECTED / brak).
 * POST – zgłasza do Meta te szablony, których jeszcze nie ma.
 */
async function ourStatus() {
  const list = await metaListTemplates()
  if (!list.ok) return { ok: false as const, error: list.error }
  const byName = new Map(list.templates.map(t => [t.name, t]))
  return {
    ok: true as const,
    templates: Object.entries(WA_TEMPLATES).map(([key, def]) => {
      const t = byName.get(def.name)
      return {
        key,
        name: def.name,
        status: t?.status ?? 'MISSING',
        category: t?.category ?? def.category,
        rejected_reason: t?.rejected_reason ?? null,
      }
    }),
  }
}

export async function GET() {
  const auth = await requireSuperAdminUser()
  if (auth.error) return auth.error
  const r = await ourStatus()
  return NextResponse.json(r, { status: r.ok ? 200 : 502 })
}

export async function POST() {
  const auth = await requireSuperAdminUser()
  if (auth.error) return auth.error
  const before = await ourStatus()
  if (!before.ok) return NextResponse.json(before, { status: 502 })
  const created: Record<string, unknown> = {}
  for (const t of before.templates) {
    if (t.status !== 'MISSING') continue
    const def = WA_TEMPLATES[t.key as keyof typeof WA_TEMPLATES] as WaTemplateDef
    created[t.name] = await metaCreateTemplate(templateCreatePayload(def))
  }
  const after = await ourStatus()
  return NextResponse.json({ created, ...after })
}
