import { NextResponse } from 'next/server'
import { jsonError, requireUser } from '@/lib/auth/company-access'
import { createServiceRoleClient } from '@/lib/supabase/server'
import {
  MAX_VIEWS_PER_LIST,
  cleanViewName,
  isSavedViewList,
  rowToView,
  type SavedListView,
} from '@/lib/saved-views/core'

export const dynamic = 'force-dynamic'

/** GET /api/saved-views?list=faktury – zapisane widoki listy zalogowanej osoby. */
export async function GET(req: Request) {
  const g = await requireUser()
  if (g.error) return g.error
  const list = new URL(req.url).searchParams.get('list')
  if (!isSavedViewList(list)) return jsonError(400, 'Nieznana lista')
  const { data, error } = await createServiceRoleClient()
    .from('office_saved_views')
    .select('id, name, config')
    .eq('user_id', g.user.id)
    .eq('config->>list', list)
    .order('created_at')
  if (error) return jsonError(500, 'Nie udało się wczytać widoków')
  const views = (data ?? []).map(r => rowToView(r, list)).filter((v): v is SavedListView => !!v)
  return NextResponse.json({ views })
}

/** POST /api/saved-views { list, name, tab, query } – zapisuje bieżący widok (ta sama nazwa = nadpisanie). */
export async function POST(req: Request) {
  const g = await requireUser()
  if (g.error) return g.error
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null
  const list = b?.list
  if (!isSavedViewList(list)) return jsonError(400, 'Nieznana lista')
  const name = cleanViewName(b?.name)
  if (!name) return jsonError(400, 'Podaj nazwę widoku')
  const tab = typeof b?.tab === 'string' ? b.tab.slice(0, 30) : null
  const query = typeof b?.query === 'string' ? b.query.slice(0, 1500) : ''
  const config = { list, tab, query }
  const db = createServiceRoleClient()
  const { data: same } = await db
    .from('office_saved_views')
    .select('id')
    .eq('user_id', g.user.id)
    .eq('config->>list', list)
    .eq('name', name)
    .maybeSingle()
  if (same) {
    const { error } = await db.from('office_saved_views').update({ config }).eq('id', same.id).eq('user_id', g.user.id)
    if (error) return jsonError(500, 'Nie udało się zapisać widoku')
    return NextResponse.json({ view: { id: String(same.id), name, tab, query } })
  }
  const { count } = await db
    .from('office_saved_views')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', g.user.id)
    .eq('config->>list', list)
  if ((count ?? 0) >= MAX_VIEWS_PER_LIST) return jsonError(400, `Najwyżej ${MAX_VIEWS_PER_LIST} widoków na liście`)
  const { data, error } = await db
    .from('office_saved_views')
    .insert({ user_id: g.user.id, name, config })
    .select('id')
    .single()
  if (error || !data) return jsonError(500, 'Nie udało się zapisać widoku')
  return NextResponse.json({ view: { id: String(data.id), name, tab, query } })
}

/** DELETE /api/saved-views?id=… – usuwa własny widok listy (tylko z config.list). */
export async function DELETE(req: Request) {
  const g = await requireUser()
  if (g.error) return g.error
  const id = new URL(req.url).searchParams.get('id') ?? ''
  if (!/^[0-9a-f-]{36}$/i.test(id)) return jsonError(400, 'Nieprawidłowy widok')
  const { error } = await createServiceRoleClient()
    .from('office_saved_views')
    .delete()
    .eq('id', id)
    .eq('user_id', g.user.id)
    .not('config->list', 'is', null)
  if (error) return jsonError(500, 'Nie udało się usunąć widoku')
  return NextResponse.json({ ok: true })
}
