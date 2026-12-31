import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { budgetLines } from '@/lib/invoicing/project-budget'
import { cleanDiaryInput } from '@/lib/construction/core'
import { insertDiary, listDiary, loadProject, storeDiaryFiles } from '@/lib/construction/server'
import { isMissingConstruction } from '@/lib/construction/budget-store'
import { CONSTR_TZ, DIARY_T } from '@/lib/construction/texts'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: CONSTR_TZ })

/** GET /api/projects/[id]/diary?before=RRRR-MM-DD — wpisy dziennika budowy (najnowsze najpierw). */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const p = await loadProject(id)
  if (!p) return apiError(404, 'project_not_found')
  const g = await guardCompany(p.company_id, undefined, undefined, 'projects')
  if (g.error) return g.error
  const before = request.nextUrl.searchParams.get('before')
  try {
    const [list, stages] = await Promise.all([
      listDiary(id, { limit: 40, before: before && /^\d{4}-\d{2}-\d{2}$/.test(before) ? before : null }),
      before ? Promise.resolve([]) : budgetLines(id).catch(() => []),
    ])
    return NextResponse.json({ ...list, stages: stages.map(l => ({ id: l.id, name: l.name })) })
  } catch (e) {
    return dbError((e as Error).message)
  }
}

/** POST /api/projects/[id]/diary — nowy wpis (multipart: entry_date, kind, text, budget_line_id, files[]). */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const p = await loadProject(id)
  if (!p) return apiError(404, 'project_not_found')
  const g = await guardCompany(p.company_id, 'invoices', undefined, 'projects', true)
  if (g.error) return g.error
  const form = await request.formData().catch(() => null)
  if (!form) return NextResponse.json({ error: DIARY_T.textOrPhoto }, { status: 400 })
  const body: Record<string, unknown> = {}
  for (const k of ['entry_date', 'kind', 'text', 'budget_line_id']) body[k] = form.get(k)
  const files = form
    .getAll('files')
    .filter((f): f is File => typeof f === 'object' && f !== null && 'arrayBuffer' in f)
    .slice(0, 12)
  const t = today()
  const fields = cleanDiaryInput(body, t, files.length)
  if (!fields) return NextResponse.json({ error: DIARY_T.textOrPhoto }, { status: 400 })
  try {
    const stored = await storeDiaryFiles(
      p.company_id,
      await Promise.all(files.map(async f => ({ bytes: await f.arrayBuffer(), mime: f.type, name: f.name }))),
      fields.entry_date,
    )
    if (!fields.text && !stored.length) return NextResponse.json({ error: DIARY_T.textOrPhoto }, { status: 400 })
    const entry = await insertDiary({
      ...fields,
      company_id: p.company_id,
      project_id: id,
      files: stored,
      source: 'panel',
      author_id: g.user.id,
      author_name: g.access.user.name || g.access.user.email || null,
    })
    return NextResponse.json({ entry })
  } catch (e) {
    const msg = (e as Error).message
    if (isMissingConstruction(msg) || /does not exist/i.test(msg))
      return NextResponse.json({ error: DIARY_T.needsMigration, needsMigration: true }, { status: 409 })
    return dbError(msg)
  }
}
