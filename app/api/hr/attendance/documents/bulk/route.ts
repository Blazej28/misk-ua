import { apiError } from '@/lib/http/api-errors'
import crypto from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccess } from '@/lib/hr/access'
import { jsonError } from '@/lib/auth/company-access'
import { docDeadline, readHrDocument } from '@/lib/hr/contracts/ai'
import { contractUpdate, matchWorker } from '@/lib/hr/contracts/sign'
import { KINDS } from '@/lib/hr/documents/kinds'
import { extraFields, syncWorkerDate } from '@/lib/hr/documents/server'
import { notifyImportantDocument } from '@/lib/hr/documents/notify'
import { linkScanToRegister } from '@/lib/hr/contracts/register-server'
import { sanitizeReading } from '@/lib/hr/documents/privacy'
import { safeFileName } from '@/lib/utils'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * Masowe wgrywanie dokumentów kadrowych (umowy, zajęcia komornicze, L4, wypowiedzenia…): każdy plik trafia
 * najpierw do skrzynki firmy (hr/<firma>/_inbox/), AI rozpoznaje dokument i wskazuje osobę z kartoteki,
 * a po potwierdzeniu plik przechodzi do dokumentów tej osoby. Ważne pisma powiadamiają księgową.
 *  POST { company_id, action: 'prepare', file_name, size } → podpisany adres wysyłki do skrzynki
 *  POST { company_id, action: 'read', path, mime_type, file_name } → odczyt AI + dopasowanie osoby
 *  POST { company_id, action: 'confirm', path, file_name, mime_type, size, worker_id, kind, signed, fields, analysis } → zapis
 *  POST { company_id, action: 'discard', path } → usunięcie pliku ze skrzynki
 */
const BUCKET = 'invoice-attachments'
const MAX_BYTES = 20 * 1024 * 1024

const isoOrNull = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null)

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const auth = await requireHrAccess(companyId, { write: true })
  if (auth.error) return auth.error
  const supabase = createServiceRoleClient()
  const inbox = `hr/${companyId}/_inbox/`
  const path = String(body.path ?? '')
  const pathOk = path.startsWith(inbox) && !path.includes('..')

  if (body.action === 'prepare') {
    if (Number(body.size ?? 0) > MAX_BYTES) return apiError(400, 'file_max_20mb')
    const p =
      inbox + crypto.randomUUID().slice(0, 8) + '/' + safeFileName(String(body.file_name ?? 'umowa.pdf'), 'umowa.pdf')
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUploadUrl(p)
    if (error || !data) return jsonError(500, 'Nie udało się przygotować wysyłki')
    return NextResponse.json({ path: data.path, token: data.token })
  }

  if (body.action === 'discard') {
    if (!pathOk) return apiError(400, 'file_path_invalid')
    await supabase.storage.from(BUCKET).remove([path])
    return NextResponse.json({ success: true })
  }

  if (body.action === 'read') {
    if (!pathOk) return apiError(400, 'file_path_invalid')
    const [{ data: file, error }, { data: company }, { data: workers }] = await Promise.all([
      supabase.storage.from(BUCKET).download(path),
      supabase.from('companies').select('name').eq('id', companyId!).maybeSingle(),
      supabase
        .from('attendance_workers')
        .select('id, first_name, last_name, pesel, contract_number')
        .eq('company_id', companyId!),
    ])
    if (error || !file) return jsonError(404, 'Nie znaleziono wysłanego pliku')
    const mime = typeof body.mime_type === 'string' && body.mime_type ? body.mime_type : file.type
    const reading = await readHrDocument({
      bytes: new Uint8Array(await file.arrayBuffer()),
      mime,
      company: (company?.name as string) || 'firma',
      companyId: companyId!,
    })
    const match = matchWorker({ ...reading, file_name: String(body.file_name ?? '') }, workers ?? [])
    return NextResponse.json({ reading, match })
  }

  if (body.action === 'confirm') {
    if (!pathOk) return apiError(400, 'file_path_invalid')
    const workerId = typeof body.worker_id === 'string' ? body.worker_id : ''
    const { data: w } = await supabase
      .from('attendance_workers')
      .select(
        'id, company_id, first_name, last_name, contract_number, contract_date, contract_start, contract_end, hourly_rate, contract_sign_status',
      )
      .eq('id', workerId)
      .eq('company_id', companyId!)
      .maybeSingle()
    if (!w) return jsonError(404, 'Nie znaleziono osoby w kartotece')

    const fileName = String(body.file_name ?? 'umowa').slice(0, 200)
    const target = `hr/${companyId}/${workerId}/${path.slice(inbox.length)}`
    const { error: mvErr } = await supabase.storage.from(BUCKET).move(path, target)
    if (mvErr) return jsonError(500, 'Nie udało się przenieść pliku do dokumentów osoby')
    const kind = KINDS.includes(String(body.kind)) ? String(body.kind) : 'contract'
    const isContract = kind === 'contract'
    const signed = body.signed === true
    const a = (body.analysis ?? {}) as Record<string, unknown>
    // badania bez streszczenia, L4 bez kodów chorób (minimalizacja danych medycznych)
    const { actions, summary } = sanitizeReading(kind, {
      actions: Array.isArray(a.actions)
        ? a.actions
            .filter((x): x is string => typeof x === 'string')
            .map(x => x.slice(0, 300))
            .slice(0, 6)
        : [],
      summary: typeof a.summary === 'string' ? a.summary.slice(0, 600) || null : null,
    })
    const f0 = (body.fields ?? {}) as Record<string, unknown>
    const { deadline, important } = docDeadline(kind, {
      deadline: isoOrNull(a.deadline),
      important: a.important === true,
      contract_end: isoOrNull(f0.contract_end),
    })
    const { data: doc, error: docErr } = await supabase
      .from('attendance_worker_documents')
      .insert({
        company_id: companyId,
        worker_id: workerId,
        name: fileName,
        kind,
        storage_path: target,
        mime_type: typeof body.mime_type === 'string' ? body.mime_type.slice(0, 100) : null,
        size_bytes: Number(body.size ?? 0) || null,
        signed: isContract && signed,
        ai_summary: summary,
        ai_actions: actions.length ? actions : null,
        ai_deadline: deadline,
        important,
        created_by: auth.access.user.id,
        // dane sprawdziła i potwierdziła osoba wgrywająca (okno wgrywania zbiorczego)
        source: 'bulk',
        reviewed_by: auth.access.user.id,
        reviewed_at: new Date().toISOString(),
        ...extraFields(a),
      })
      .select('id, kind, valid_until, issued_on')
      .single()
    if (docErr || !doc) {
      await supabase.storage.from(BUCKET).remove([target])
      return jsonError(500, 'Nie udało się zapisać dokumentu')
    }
    if (important) {
      await notifyImportantDocument({
        companyId: companyId!,
        documentId: doc.id as string,
        workerName: `${w.first_name} ${w.last_name}`,
        kind,
        summary,
        actions,
        deadline,
      })
    }
    if (!isContract) {
      const synced = await syncWorkerDate({
        worker_id: workerId,
        ...(doc as { kind: string; valid_until: string | null; issued_on: string | null }),
      })
      return NextResponse.json({ success: true, updated: synced ? [synced] : [], older: false, notified: important })
    }

    const f = (body.fields ?? {}) as Record<string, unknown>
    const rate = Number(f.hourly_rate)
    const { update, older } = contractUpdate(w as never, {
      contract_number: typeof f.contract_number === 'string' ? f.contract_number.trim().slice(0, 100) || null : null,
      contract_date: isoOrNull(f.contract_date),
      contract_start: isoOrNull(f.contract_start),
      contract_end: isoOrNull(f.contract_end),
      hourly_rate: Number.isFinite(rate) && rate > 0 && rate < 10000 ? rate : null,
    })
    const now = new Date().toISOString()
    const patch: Record<string, unknown> = { ...update }
    if ('contract_end' in update)
      Object.assign(patch, { contract_reminder_month_sent_at: null, contract_reminder_week_sent_at: null })
    // Skan podpisanej zamyka sprawę; nowa (niepodpisana) umowa zaczyna pilnowanie podpisu od nowa.
    // Starsza umowa nie zmienia stanu podpisu obecnej.
    if (signed) Object.assign(patch, { contract_sign_status: 'scanned', contract_sign_since: now })
    else if (!older)
      Object.assign(patch, {
        contract_sign_status: 'to_sign',
        contract_sign_since: now,
        contract_sign_reminder_sent_at: null,
      })
    // rejestr umów: podpisany skan zamyka umowę czekającą na podpis (dopasowanie po numerze umowy)
    if (signed) {
      await linkScanToRegister(supabase, {
        companyId: companyId!,
        workerId,
        documentId: doc.id as string,
        signed: true,
        contractNumber: typeof f.contract_number === 'string' ? f.contract_number : null,
        userId: auth.access.user.id,
      }).catch(() => null)
    }
    if (Object.keys(patch).length) {
      patch.updated_at = now
      const { error: upErr } = await supabase
        .from('attendance_workers')
        .update(patch)
        .eq('id', workerId)
        .eq('company_id', companyId!)
      if (upErr) return jsonError(500, 'Plik zapisano, ale nie udało się uzupełnić danych umowy')
    }
    return NextResponse.json({ success: true, updated: Object.keys(update), older })
  }

  return apiError(400, 'unknown_action')
}
