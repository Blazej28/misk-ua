import { NextRequest, NextResponse } from 'next/server'
import { jsonError } from '@/lib/auth/company-access'
import { pngSize } from '@/lib/stamps/pdf'
import { ST } from '@/lib/stamps/texts'
import {
  STAMP_BUCKET,
  STAMP_COLUMNS,
  STAMP_MAX_BYTES,
  canUseStamp,
  missingTable,
  newStampPath,
  parseIds,
  stampAccess,
  validMembers,
  type StampRow,
} from '@/lib/stamps/server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

const KINDS = ['stamp', 'signature', 'stamp_signature']
const clean = (v: unknown, max = 120) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')

/**
 * GET /api/stamps?companyId=… → pieczątki i podpisy, których mogę używać (Właściciel/Administrator: wszystkie)
 * oraz lista osób firmy do udostępniania (tylko dla zarządzających).
 */
export async function GET(request: NextRequest) {
  const g = await stampAccess(request.nextUrl.searchParams.get('companyId'))
  if (g.error) return g.error
  const { db, user, companyId, canManage } = g.access
  const { data, error } = await db
    .from('company_stamps')
    .select(STAMP_COLUMNS)
    .eq('company_id', companyId)
    .is('deleted_at', null)
    .order('created_at')
  if (error) {
    if (missingTable(error))
      return NextResponse.json({ stamps: [], canManage, members: [], missing: true, error: ST.errMissingTable })
    return jsonError(safeErrorStatus(error.message), safeErrorText(error.message))
  }
  const all = (data ?? []) as StampRow[]
  const stamps = all
    .filter(s => canManage || canUseStamp(s, user.id))
    .map(s => ({
      ...s,
      can_use: canUseStamp(s, user.id),
      allowed_user_ids: canManage ? (s.allowed_user_ids ?? []) : undefined,
    }))
  let members: { user_id: string; name: string; email: string; role: string }[] = []
  if (canManage) {
    const { data: rows } = await db
      .from('company_users')
      .select('user_id, role, users:user_id (name, email)')
      .eq('company_id', companyId)
    const seen = new Set<string>()
    for (const r of (rows ?? []) as unknown as {
      user_id: string
      role: string
      users: { name: string | null; email: string | null } | null
    }[]) {
      if (seen.has(r.user_id)) continue
      seen.add(r.user_id)
      members.push({
        user_id: r.user_id,
        role: r.role,
        name: r.users?.name || r.users?.email || '—',
        email: r.users?.email ?? '',
      })
    }
    members = members.sort((a, b) => a.name.localeCompare(b.name, ST.locale))
  }
  return NextResponse.json({ stamps, canManage, members, me: user.id }, { headers: { 'Cache-Control': 'no-store' } })
}

/** POST /api/stamps (multipart): companyId, kind, label, person_name, person_function, width_mm, allowed (JSON), file (PNG bez tła). */
export async function POST(request: NextRequest) {
  const fd = await request.formData().catch(() => null)
  if (!fd) return jsonError(400, ST.errImage)
  const g = await stampAccess(String(fd.get('companyId') ?? ''))
  if (g.error) return g.error
  const { db, user, companyId, canManage } = g.access
  if (!canManage) return jsonError(403, ST.errManage)
  const file = fd.get('file')
  if (!(file instanceof Blob)) return jsonError(400, ST.errImage)
  if (file.size > STAMP_MAX_BYTES) return jsonError(400, ST.errImageSize)
  const bytes = new Uint8Array(await file.arrayBuffer())
  const size = pngSize(bytes)
  if (!size) return jsonError(400, ST.errImage)
  const kind = KINDS.includes(String(fd.get('kind'))) ? String(fd.get('kind')) : 'stamp'
  const label = clean(fd.get('label')) || ST.kinds[kind]
  const widthMm = Math.min(150, Math.max(10, Number(fd.get('width_mm')) || 40))
  const allowed = await validMembers(g.access.db, companyId, parseIds(fd.get('allowed')))
  if (!allowed.includes(user.id) && !allowed.length) allowed.push(user.id)

  const path = newStampPath(companyId)
  const up = await db.storage.from(STAMP_BUCKET).upload(path, bytes, { contentType: 'image/png', upsert: false })
  if (up.error)
    return jsonError(
      500,
      missingTable(up.error) || /bucket/i.test(up.error.message) ? ST.errMissingTable : safeErrorText(up.error.message),
    )
  const { data, error } = await db
    .from('company_stamps')
    .insert({
      company_id: companyId,
      kind,
      label,
      person_name: clean(fd.get('person_name')) || null,
      person_function: clean(fd.get('person_function')) || null,
      storage_path: path,
      width_px: size.width,
      height_px: size.height,
      width_mm: widthMm,
      allowed_user_ids: allowed,
      created_by: user.id,
    })
    .select(STAMP_COLUMNS)
    .single()
  if (error || !data) {
    await db.storage.from(STAMP_BUCKET).remove([path])
    return jsonError(500, missingTable(error) ? ST.errMissingTable : (safeErrorText(error?.message) ?? ST.errSave))
  }
  return NextResponse.json({ stamp: { ...data, can_use: allowed.includes(user.id) } })
}
