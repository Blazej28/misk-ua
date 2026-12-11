import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getSessionUser } from '@/lib/session'
import { jsonError, requireCompanyAccess } from '@/lib/auth/company-access'
import { decodeBrief, setBriefPrefs } from '@/lib/si-msk/brief'
import { restoreAnomaly } from '@/lib/si-msk/anomalies'
import { withdrawSuggestion } from '@/lib/si-msk/suggestions'
import { resumeDunning } from '@/lib/si-msk/dunning'
import { addMemory, getMemory, setMemory } from '@/lib/si-msk/user-memory'

export const dynamic = 'force-dynamic'

/**
 * POST /api/si-msk/cofnij {op, arg, companyId} – „Cofnij” przy akcji MiSKi w okienku czatu:
 * brief = przywróć poprzednie ustawienia porannego briefu (własne), anomaly = pokaż znowu rzecz oznaczoną „w porządku”,
 * suggestion = wycofaj własną sugestię, dunning-pause = wznów przypomnienia o płatności. Zawsze tylko w granicach uprawnień zalogowanej osoby.
 */
export async function POST(request: NextRequest) {
  const user = await getSessionUser()
  if (!user || user.previewBy) return jsonError(401, 'Zaloguj się')
  const body = (await request.json().catch(() => ({}))) as { op?: string; arg?: string; companyId?: string }
  const arg = typeof body.arg === 'string' ? body.arg.slice(0, 200) : ''
  const db = createServiceRoleClient()
  try {
    if (body.op === 'brief') {
      const prev = decodeBrief(arg)
      if (!prev) return jsonError(400, 'Zły stan')
      if (prev.companyId) {
        const g = await requireCompanyAccess(prev.companyId)
        if (g.error) return g.error
      }
      await setBriefPrefs(db, user.id, prev)
      return NextResponse.json({ ok: true })
    }
    if (body.op === 'anomaly') {
      const g = await requireCompanyAccess(body.companyId)
      if (g.error) return g.error
      await restoreAnomaly(db, body.companyId!, arg)
      return NextResponse.json({ ok: true })
    }
    if (body.op === 'dunning-pause') {
      const g = await requireCompanyAccess(body.companyId, { permission: 'invoices' })
      if (g.error) return g.error
      await resumeDunning(db, body.companyId!, arg.split(','))
      return NextResponse.json({ ok: true })
    }
    if (body.op === 'suggestion') {
      return (await withdrawSuggestion(db, user.id, arg)) ? NextResponse.json({ ok: true }) : jsonError(404, 'Sugestia jest już rozpatrywana')
    }
    if (body.op === 'ask-first') {
      await setMemory(db, user.id, { ask_first: arg === '1' })
      return NextResponse.json({ ok: true })
    }
    if (body.op === 'memory-forget' || body.op === 'memory-restore') {
      const m = await getMemory(db, user.id)
      const items = body.op === 'memory-forget' ? m.items.filter(x => x !== arg) : addMemory(m.items, arg)
      await setMemory(db, user.id, { memory: items })
      return NextResponse.json({ ok: true })
    }
    return jsonError(400, 'Nieznana akcja')
  } catch (e) {
    return jsonError(500, (e as Error).message)
  }
}
