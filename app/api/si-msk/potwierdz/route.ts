import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireCompanyAccess } from '@/lib/auth/company-access'
import { canUseSiMsk, SI_MSK_FORBIDDEN, siSectionsFor } from '@/lib/si-msk/scope'
import { cancelPendingWrites, claimPendingWrite, runPendingWrite } from '@/lib/si-msk/pending-writes'
import { appWriteTools } from '@/lib/si-msk/write-tools'
import { logServerActions } from '@/lib/si-msk/action-log'
import { pickActions, type MiskaAssistantAction } from '@/lib/si-msk/assistant-actions-core'
import { AT } from '@/lib/si-msk/assistant-actions-texts'

export const dynamic = 'force-dynamic'

/**
 * POST /api/si-msk/potwierdz { id, yes } – kliknięcie „Zapisz” / „Anuluj” (albo „tak” / „nie”) na karcie zapisu MiSKi.
 * Zapis przygotowany w rozmowie (miska_pending_writes) wykonuje się tylko tu: raz, przez 30 minut, dla tej samej osoby,
 * narzędziem zbudowanym od nowa z jej OBECNYMI uprawnieniami w firmie zapisu (przegląd 15.12, F-15).
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { id?: unknown; yes?: unknown }
  const id = typeof body.id === 'string' && /^[0-9a-f-]{36}$/i.test(body.id) ? body.id : null
  if (!id) return jsonError(400, 'Brak zapisu')
  const db = createServiceRoleClient()
  const { data: row } = await db.from('miska_pending_writes').select('company_id, channel').eq('id', id).maybeSingle()
  if (!row || row.channel !== 'app') return jsonError(404, AT.pw.expired)
  const g = await requireCompanyAccess(String(row.company_id), { module: 'si_msk', write: true })
  if (g.error) return g.error
  const { access } = g
  if (!canUseSiMsk(access.role, access.isSuperAdmin)) return jsonError(403, SI_MSK_FORBIDDEN)
  // „Widok jako” nie zatwierdza zapisów w imieniu oglądanej osoby
  if (access.previewBy ?? access.user.previewBy)
    return jsonError(403, 'W podglądzie „jako użytkownik” nie można zapisywać')

  if (body.yes !== true) {
    await cancelPendingWrites(db, access.user.id, { id })
    return NextResponse.json({ ok: true, text: AT.confirmCancelled })
  }
  const claimed = await claimPendingWrite(db, { id, userId: access.user.id })
  if (!claimed) return jsonError(409, AT.pw.expired)

  const actions: MiskaAssistantAction[] = []
  const tools = appWriteTools({
    supabase: db,
    companyId: claimed.company_id,
    access: {
      userId: access.user.id,
      role: access.role,
      permissions: access.permissions,
      isSuperAdmin: access.isSuperAdmin,
      preview: false,
    },
    sections: siSectionsFor(access.role, access.permissions, access.isSuperAdmin),
    actions,
  })
  const r = await runPendingWrite(db, claimed, tools)
  const done = pickActions(actions)
  // dziennik MiSKi: zmiany z „Cofnij” (przypomnienie, brief, pamięć…) same; pozostałe – jedna linia bez cofania
  await logServerActions(db, access.user.id, done).catch(() => {})
  if (r.ok && !done.some(a => a.type === 'undoable' || a.type === 'reminder'))
    await db
      .from('miska_action_log')
      .insert({
        user_id: access.user.id,
        company_id: claimed.company_id,
        label: claimed.question.replace(/\?$/, '').slice(0, 300),
        undo: null,
      })
      .then(
        () => {},
        () => {},
      )
  return NextResponse.json({ ok: r.ok, text: r.text, actions: done }, { status: r.ok ? 200 : 422 })
}
