import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { putPrivateFile } from '@/lib/storage/private-blob'
import { contentMime } from '@/lib/files/mime'
import { wzKey, monthRange, wzLineNet, wzState } from '@/lib/purchases/wz-core'
import { linkAndApplyQuietly, readWzFile, WZ_FILE_TYPES } from '@/lib/purchases/wz-server'
import { projectChoices, WZ_ACCESS, WZ_WRITE } from '@/lib/purchases/wz-access'
import { saveNoteLines, noteFields, type LineInput } from '@/lib/purchases/wz-save'
import { WZ_T } from '@/lib/purchases/wz-texts'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

/**
 * GET /api/purchases/wz?companyId=…&month=RRRR-MM&status=all|open|to_approve|settled|unassigned
 * WZ od dostawców z liczbą pozycji opisanych projektem i powiązaną fakturą zakupową.
 * Przy okazji wiąże nowe faktury z WZ i przenosi projekty (gdy faktura nie jest jeszcze opisana).
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('companyId')
  const g = await requireCompanyAccess(companyId, WZ_ACCESS)
  if (g.error) return g.error
  const access = g.access
  if (!access.ownOnly) await linkAndApplyQuietly(companyId!)
  const supabase = createServiceRoleClient()
  let q = supabase
    .from('received_delivery_notes')
    .select(
      'id, number, issue_date, supplier_name, supplier_nip, notes, file_path, file_name, invoice_id, created_by, created_at, invoice:ksef_imported_invoices!invoice_id(id, invoice_number, wz_applied_at, wz_status), lines:received_delivery_note_lines(project_id, quantity, unit_price, net_amount)',
    )
    .eq('company_id', companyId!)
    .order('issue_date', { ascending: false, nullsFirst: true })
    .order('created_at', { ascending: false })
    .limit(500)
  const range = monthRange(sp.get('month') ?? '')
  if (range) q = q.gte('issue_date', range.from).lt('issue_date', range.to)
  if (access.ownOnly) q = q.eq('created_by', access.user.id)
  const { data, error } = await q
  if (error)
    return NextResponse.json(
      {
        error: /received_delivery_notes/.test(safeErrorText(error.message))
          ? WZ_T.errNoMigration
          : safeErrorText(error.message),
      },
      { status: safeErrorStatus(error.message) },
    )
  const ids = [...new Set((data ?? []).map(r => r.created_by).filter(Boolean))] as string[]
  const { data: users } = ids.length ? await supabase.from('users').select('id, name').in('id', ids) : { data: [] }
  const names = new Map((users ?? []).map(u => [u.id as string, u.name as string]))
  const status = sp.get('status') ?? 'all'
  const notes = (data ?? [])
    .map(r => {
      const lines = (r.lines ?? []) as {
        project_id: string | null
        quantity: number | null
        unit_price: number | null
        net_amount: number | null
      }[]
      const { lines: _l, ...rest } = r
      const nets = lines.map(wzLineNet)
      const invoice = (Array.isArray(r.invoice) ? r.invoice[0] : r.invoice) as { wz_status?: string | null } | null
      return {
        ...rest,
        state: wzState({ invoice_id: r.invoice_id as string | null, invoice }),
        net_value:
          lines.length && nets.every(v => v != null)
            ? Math.round((nets as number[]).reduce((s, v) => s + v, 0) * 100) / 100
            : null,
        lines_total: lines.length,
        lines_assigned: lines.filter(l => l.project_id).length,
        created_by_name: r.created_by ? (names.get(r.created_by) ?? null) : null,
      }
    })
    .filter(r =>
      status === 'open'
        ? r.state === 'open'
        : status === 'to_approve'
          ? r.state === 'to_approve'
          : status === 'settled'
            ? r.state === 'settled'
            : status === 'unassigned'
              ? r.lines_assigned < r.lines_total || r.lines_total === 0
              : true,
    )
  const choices = await projectChoices(companyId!, access)
  return NextResponse.json({ notes, ...choices, ownOnly: access.ownOnly }, { headers: { 'Cache-Control': 'no-store' } })
}

/**
 * POST — nowa WZ.
 * multipart/form-data: companyId, file (PDF / zdjęcie) → AI odczytuje numer, datę, dostawcę i pozycje (i proponuje projekt),
 * application/json: { companyId, number, issue_date, supplier_name, supplier_nip, notes, lines: [{ name, quantity, unit, project_id }] }.
 */
export async function POST(request: NextRequest) {
  const isForm = (request.headers.get('content-type') ?? '').includes('multipart/form-data')
  const form = isForm ? await request.formData().catch(() => null) : null
  const body = isForm ? null : ((await request.json().catch(() => ({}))) as Record<string, unknown>)
  const companyId = String(form?.get('companyId') ?? body?.companyId ?? '') || null
  const g = await requireCompanyAccess(companyId, WZ_WRITE)
  if (g.error) return g.error
  const access = g.access
  const supabase = createServiceRoleClient()

  let fields = body ? noteFields(body) : null
  let lines: LineInput[] = Array.isArray(body?.lines) ? (body!.lines as LineInput[]) : []
  let file: { path: string; name: string; mime: string } | null = null
  let readError: string | null = null

  if (form) {
    const f = form.get('file')
    if (!(f instanceof File)) return NextResponse.json({ error: WZ_T.errPickFile }, { status: 400 })
    if (f.size > 20 * 1024 * 1024) return NextResponse.json({ error: WZ_T.errTooBig }, { status: 400 })
    const bytes = new Uint8Array(await f.arrayBuffer())
    const mime = contentMime(f.type, bytes, WZ_FILE_TYPES)
    if (!WZ_FILE_TYPES.includes(mime)) return NextResponse.json({ error: WZ_T.errFileType }, { status: 400 })
    const ext = mime === 'application/pdf' ? 'pdf' : mime.split('/')[1].replace('jpeg', 'jpg')
    const path = `documents/${companyId}/wz/${crypto.randomUUID()}.${ext}`
    try {
      await putPrivateFile(path, Buffer.from(bytes), mime)
      file = { path, name: f.name.slice(0, 200), mime }
    } catch (e) {
      console.error('[wz] blob:', (e as Error).message)
      return NextResponse.json({ error: WZ_T.errUpload }, { status: 500 })
    }
    const [{ data: company }, choices] = await Promise.all([
      supabase.from('companies').select('name, nip').eq('id', companyId!).maybeSingle(),
      projectChoices(companyId!, access),
    ])
    const reading = await readWzFile({
      bytes,
      mime,
      companyId: companyId!,
      company: { name: (company?.name as string) ?? '', nip: (company?.nip as string | null) ?? null },
      projects: choices.projects.filter(p => !p.status || p.status === 'active'),
    })
    if ('error' in reading) {
      readError = reading.error
      fields = { number: '', issue_date: null, supplier_name: null, supplier_nip: null, notes: null }
    } else {
      fields = {
        number: reading.number ?? '',
        issue_date: reading.issue_date,
        supplier_name: reading.supplier_name,
        supplier_nip: reading.supplier_nip,
        notes: null,
      }
      lines = reading.lines.map(l => ({ ...l, project_id: reading.project_id }))
    }
  }
  if (!fields) return NextResponse.json({ error: WZ_T.errNumber }, { status: 400 })
  if (!form && !fields.number) return NextResponse.json({ error: WZ_T.errNumber }, { status: 400 })

  const { data: note, error } = await supabase
    .from('received_delivery_notes')
    .insert({
      company_id: companyId,
      ...fields,
      number_key: wzKey(fields.number),
      file_path: file?.path ?? null,
      file_name: file?.name ?? null,
      mime_type: file?.mime ?? null,
      created_by: access.user.id,
    })
    .select('id')
    .single()
  if (error)
    return NextResponse.json(
      {
        error: /received_delivery_notes/.test(safeErrorText(error.message))
          ? WZ_T.errNoMigration
          : safeErrorText(error.message),
      },
      { status: safeErrorStatus(error.message) },
    )
  const saved = await saveNoteLines(note.id as string, companyId!, lines)
  if ('error' in saved) return NextResponse.json({ error: saved.error }, { status: 400 })
  const link = await linkAndApplyQuietly(companyId!)
  return NextResponse.json({ id: note.id, readError, ...link })
}
