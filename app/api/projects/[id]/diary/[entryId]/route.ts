import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { storeDiaryFiles } from '@/lib/construction/server'
import type { DiaryFile } from '@/lib/construction/core'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** PATCH /api/projects/[id]/diary/[entryId] — dopina kolejne zdjęcia do wpisu (multipart files[]; duże wpisy idą paczkami). */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string; entryId: string }> }) {
  const { id, entryId } = await params
  const db = createServiceRoleClient()
  const { data: row } = await db
    .from('project_diary_entries')
    .select('id, company_id, author_id, entry_date, files')
    .eq('id', entryId)
    .eq('project_id', id)
    .maybeSingle()
  if (!row) return apiError(404, 'entry_not_found')
  const g = await guardCompany(row.company_id as string, 'invoices', undefined, 'projects', true)
  if (g.error) return g.error
  if (row.author_id !== g.user.id && g.access.ownOnly) return apiError(403, 'no_permission')
  const form = await request.formData().catch(() => null)
  const files = (form?.getAll('files') ?? [])
    .filter((f): f is File => typeof f === 'object' && f !== null && 'arrayBuffer' in f)
    .slice(0, 12)
  const prev = (Array.isArray(row.files) ? row.files : []) as DiaryFile[]
  if (!files.length || prev.length + files.length > 40)
    return NextResponse.json({ error: 'Brak plików albo za dużo plików we wpisie' }, { status: 400 })
  try {
    const stored = await storeDiaryFiles(
      row.company_id as string,
      await Promise.all(files.map(async f => ({ bytes: await f.arrayBuffer(), mime: f.type, name: f.name }))),
      row.entry_date as string,
    )
    const { error } = await db
      .from('project_diary_entries')
      .update({ files: [...prev, ...stored], updated_at: new Date().toISOString() })
      .eq('id', entryId)
    if (error) return dbError(error.message)
    return NextResponse.json({ ok: true, added: stored.length })
  } catch (e) {
    return dbError((e as Error).message)
  }
}

/** DELETE /api/projects/[id]/diary/[entryId] — usuwa wpis z dziennika budowy. */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string; entryId: string }> }) {
  const { id, entryId } = await params
  const db = createServiceRoleClient()
  const { data: row } = await db
    .from('project_diary_entries')
    .select('id, company_id, author_id')
    .eq('id', entryId)
    .eq('project_id', id)
    .maybeSingle()
  if (!row) return apiError(404, 'entry_not_found')
  const g = await guardCompany(row.company_id as string, 'invoices', undefined, 'projects', true)
  if (g.error) return g.error
  // Rola „Pracownik” usuwa tylko swoje wpisy
  if (g.access.ownOnly && row.author_id !== g.user.id) return apiError(403, 'no_permission')
  const { error } = await db.from('project_diary_entries').delete().eq('id', entryId)
  if (error) return dbError(error.message)
  return NextResponse.json({ ok: true })
}
