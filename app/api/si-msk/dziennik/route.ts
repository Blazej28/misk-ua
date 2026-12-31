import { apiError } from '@/lib/http/api-errors'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getSessionUser } from '@/lib/session'
import { jsonError } from '@/lib/auth/company-access'
import { listLog, logAction, markUndone } from '@/lib/si-msk/action-log'
import { isUndo } from '@/lib/si-msk/action-log-core'
import { getMemory, removeMemory, setMemory } from '@/lib/si-msk/user-memory'

export const dynamic = 'force-dynamic'

/**
 * Etap 10: dziennik działań MiSKi zalogowanej osoby (tylko własne wpisy).
 * GET → {items, memory, askFirst}; POST {companyId,label,undo} – wpis po potwierdzeniu w przeglądarce;
 * PATCH {id} albo {match} – oznacz jako cofnięte; PUT {askFirst?, forget?} – ustawienia i pamięć.
 * Samo cofnięcie robi przeglądarka zwykłymi API (z kontrolą uprawnień), tu jest tylko zapis.
 */
async function user() {
  const u = await getSessionUser()
  return u && !u.previewBy ? u : null
}

export async function GET() {
  const u = await user()
  if (!u) return apiError(401, 'login')
  const db = createServiceRoleClient()
  const [items, mem] = await Promise.all([listLog(db, u.id), getMemory(db, u.id)])
  return NextResponse.json({ items, memory: mem.items, askFirst: mem.askFirst })
}

export async function POST(request: NextRequest) {
  const u = await user()
  if (!u) return apiError(401, 'login')
  const b = (await request.json().catch(() => ({}))) as { companyId?: unknown; label?: unknown; undo?: unknown }
  const label = typeof b.label === 'string' ? b.label.trim() : ''
  if (!label) return jsonError(400, 'Brak opisu')
  const undo = isUndo(b.undo) && JSON.stringify(b.undo).length < 4000 ? b.undo : null
  await logAction(createServiceRoleClient(), u.id, {
    label,
    undo,
    companyId: typeof b.companyId === 'string' ? b.companyId : null,
  })
  return NextResponse.json({ ok: true })
}

export async function PATCH(request: NextRequest) {
  const u = await user()
  if (!u) return apiError(401, 'login')
  const b = (await request.json().catch(() => ({}))) as { id?: unknown; match?: unknown }
  const db = createServiceRoleClient()
  if (typeof b.id === 'string') {
    await markUndone(db, u.id, b.id)
  } else if (isUndo(b.match)) {
    const { data } = await db
      .from('miska_action_log')
      .select('id')
      .eq('user_id', u.id)
      .is('undone_at', null)
      .contains('undo', b.match)
      .order('created_at', { ascending: false })
      .limit(1)
    if (data?.[0]) await markUndone(db, u.id, String(data[0].id))
  }
  return NextResponse.json({ ok: true })
}

export async function PUT(request: NextRequest) {
  const u = await user()
  if (!u) return apiError(401, 'login')
  const b = (await request.json().catch(() => ({}))) as { askFirst?: unknown; forget?: unknown }
  const db = createServiceRoleClient()
  const m = await getMemory(db, u.id)
  try {
    if (typeof b.askFirst === 'boolean') await setMemory(db, u.id, { ask_first: b.askFirst })
    if (typeof b.forget === 'string') await setMemory(db, u.id, { memory: removeMemory(m.items, b.forget).items })
  } catch (e) {
    return jsonError(safeErrorStatus((e as Error).message), safeErrorText((e as Error).message))
  }
  const after = await getMemory(db, u.id)
  return NextResponse.json({ memory: after.items, askFirst: after.askFirst })
}
