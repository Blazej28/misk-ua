import crypto from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccess } from '@/lib/hr/access'
import { jsonError } from '@/lib/auth/company-access'
import { MONTHS_PL, defaultIssueDate, parsePeriod } from '@/lib/hr/attendance/calendar'
import { billNumber } from '@/lib/hr/attendance/types'
import { KINDS, RETAINED_KINDS, canDeleteDocument, RETENTION_YEARS, isExtraKind } from '@/lib/hr/documents/kinds'
import { proposalOf, sanitizeReading } from '@/lib/hr/documents/privacy'
import { extraFields, syncWorkerDate } from '@/lib/hr/documents/server'
import { readHrDocument } from '@/lib/hr/contracts/ai'
import { notifyImportantDocument } from '@/lib/hr/documents/notify'
import { countSignatures, safeStorageName } from '@/lib/hr/contracts/esign'
import { rewriteCompatible } from '@/lib/hr/contracts/generator'
import { linkScanToRegister } from '@/lib/hr/contracts/register-server'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** Pliki zleceniobiorców leżą w tym samym prywatnym magazynie co załączniki faktur, pod hr/<firma>/<osoba>/. */
const BUCKET = 'invoice-attachments'
const MAX_BYTES = 20 * 1024 * 1024
const DOC_COLUMNS = 'id, worker_id, name, kind, mime_type, size_bytes, signed, ai_summary, ai_actions, ai_deadline, important, handled_at, created_at, e_signatures, signed_from_id, share_expires_at, title, doc_number, issued_on, valid_until, replaced_by, notes, review_status, reviewed_at, ai_proposal, source'

function safeName(name: string) {
  const base = name.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '_')
  return base.slice(-120) || 'dokument.pdf'
}

async function workerAccess(workerId: string | null) {
  if (!workerId) return { error: jsonError(400, 'Brak osoby') }
  const supabase = createServiceRoleClient()
  const { data } = await supabase.from('attendance_workers').select('id, company_id').eq('id', workerId).maybeSingle()
  if (!data) return { error: jsonError(404, 'Nie znaleziono osoby') }
  const auth = await requireHrAccess(data.company_id as string)
  if (auth.error) return { error: auth.error }
  return { companyId: data.company_id as string, userId: auth.access.user.id }
}

async function docAccess(id: string | null) {
  if (!id) return { error: jsonError(400, 'Brak dokumentu') }
  const supabase = createServiceRoleClient()
  const { data } = await supabase.from('attendance_worker_documents').select('*').eq('id', id).maybeSingle()
  if (!data) return { error: jsonError(404, 'Nie znaleziono dokumentu') }
  const auth = await requireHrAccess(data.company_id as string)
  if (auth.error) return { error: auth.error }
  return { doc: data }
}

/**
 * GET ?workerId=… → wszystkie dokumenty osoby: wgrane pliki oraz listy obecności i rachunki z zapisanych miesięcy.
 * GET ?id=…&download=1 → podpisany link (5 min) do pliku.
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const supabase = createServiceRoleClient()
  if (sp.get('download')) {
    const g = await docAccess(sp.get('id'))
    if (g.error) return g.error
    // ?sign=1 → plik do podpisu na podpis.gov.pl: starszy PDF z programu (strumienie obiektów) przepisujemy raz
    // do zapisu zgodnego, bo gov.pl odrzucał go jako „zabezpieczony hasłem”. Pliki z podpisem zostają nietknięte.
    // Tak samo przy każdym pobraniu umowy na dysk: zaszyfrowany PDF (np. z wFirmy) gov.pl odrzuca jako „zabezpieczony hasłem”.
    if (sp.get('sign') === '1' || (sp.get('attachment') === '1' && g.doc.kind === 'contract'))
      await makeSignable(g.doc as { id: string; storage_path: string; mime_type: string | null; e_signatures: number | null })
    // ?attachment=1 → plik od razu się pobiera, pod czytelną nazwą (bez identyfikatora z magazynu)
    const attachment = sp.get('attachment') === '1'
    const { data, error } = await supabase.storage
      .from(BUCKET)
      .createSignedUrl(g.doc.storage_path as string, 300, attachment ? { download: safeStorageName(g.doc.name as string) } : undefined)
    if (error || !data) return jsonError(500, 'Nie udało się pobrać pliku')
    return NextResponse.json({ url: data.signedUrl })
  }

  // ?companyId=…&kind=contract → pliki wszystkich osób firmy (np. umowy na stronie Umowy)
  const companyId = sp.get('companyId')
  if (companyId && !sp.get('workerId')) {
    const auth = await requireHrAccess(companyId)
    if (auth.error) return auth.error
    let q = supabase
      .from('attendance_worker_documents')
      .select(DOC_COLUMNS)
      .eq('company_id', companyId)
    const kind = sp.get('kind')
    if (kind && KINDS.includes(kind)) q = q.eq('kind', kind)
    const { data, error } = await q.order('created_at', { ascending: false }).limit(1000)
    if (error) return jsonError(500, 'Nie udało się wczytać dokumentów')
    return NextResponse.json({ files: data ?? [] })
  }

  const workerId = sp.get('workerId')
  const g = await workerAccess(workerId)
  if (g.error) return g.error
  const [{ data: files }, { data: months }, { data: people }] = await Promise.all([
    supabase
      .from('attendance_worker_documents')
      .select(DOC_COLUMNS)
      .eq('worker_id', workerId!)
      .order('created_at', { ascending: false }),
    supabase
      .from('attendance_months')
      .select('period, issue_date, first_number, rows')
      .eq('company_id', g.companyId)
      .contains('rows', [{ worker_id: workerId }])
      .order('period', { ascending: false })
      .limit(60),
    supabase.from('attendance_workers').select('id, first_name, last_name').eq('company_id', g.companyId),
  ])
  const names = new Map((people ?? []).map(p => [p.id as string, p as { first_name: string; last_name: string }]))
  const generated = (months ?? []).map(m => {
    const ids = ((m.rows as { worker_id: string }[]) ?? [])
      .map(r => r.worker_id)
      .filter(id => names.has(id))
      .sort((a, b) => {
        const x = names.get(a)!
        const y = names.get(b)!
        return x.last_name.localeCompare(y.last_name, 'pl') || x.first_name.localeCompare(y.first_name, 'pl')
      })
    const p = parsePeriod(m.period as string)!
    const issue = (m.issue_date as string) || defaultIssueDate(m.period as string)
    return {
      period: m.period,
      label: `${MONTHS_PL[p.month - 1]} ${p.year}`,
      bill_number: billNumber((m.first_number as number) + Math.max(0, ids.indexOf(workerId!)), issue),
    }
  })
  return NextResponse.json({ files: files ?? [], generated })
}

/**
 * POST { worker_id, action: 'prepare', file_name, size } → podpisany adres wysyłki
 * POST { worker_id, action: 'confirm', path, file_name, mime_type, size, kind } → zapis dokumentu
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const workerId = typeof body.worker_id === 'string' ? body.worker_id : null
  const g = await workerAccess(workerId)
  if (g.error) return g.error
  const size = Number(body.size ?? 0)
  if (size > MAX_BYTES) return jsonError(400, 'Plik może mieć najwyżej 20 MB')
  const prefix = `hr/${g.companyId}/${workerId}/`
  const supabase = createServiceRoleClient()

  if (body.action === 'prepare') {
    const path = prefix + crypto.randomUUID().slice(0, 8) + '/' + safeName(String(body.file_name ?? 'dokument.pdf'))
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUploadUrl(path)
    if (error || !data) return jsonError(500, 'Nie udało się przygotować wysyłki')
    return NextResponse.json({ path: data.path, token: data.token })
  }
  if (body.action === 'confirm') {
    const path = String(body.path ?? '')
    if (!path.startsWith(prefix) || path.includes('..')) return jsonError(400, 'Nieprawidłowa ścieżka pliku')
    // 'auto' = rodzaj rozpozna AI po zapisie pliku
    const auto = body.kind === 'auto'
    const kind = auto ? 'other' : KINDS.includes(String(body.kind)) ? String(body.kind) : 'other'
    const extra = extraFields(body)
    // „Odnów”: nowy dokument zastępuje stary (stary zostaje w historii, bez przypomnień)
    const replaces = typeof body.replaces === 'string' ? body.replaces : null
    const { data, error } = await supabase
      .from('attendance_worker_documents')
      .insert({
        company_id: g.companyId,
        worker_id: workerId,
        name: String(body.file_name ?? 'dokument').slice(0, 200),
        kind,
        storage_path: path,
        mime_type: typeof body.mime_type === 'string' ? body.mime_type.slice(0, 100) : null,
        size_bytes: size || null,
        signed: body.signed === true,
        created_by: g.userId,
        source: 'panel',
        ...extra,
      })
      .select(DOC_COLUMNS)
      .single()
    if (error) return jsonError(500, 'Nie udało się zapisać dokumentu')
    if (replaces)
      await supabase
        .from('attendance_worker_documents')
        .update({ replaced_by: data.id })
        .eq('id', replaces)
        .eq('worker_id', workerId!)
        .neq('id', data.id)
    if (auto) {
      const file = await analyzeStored(data as Record<string, unknown>, path, g.companyId, workerId!, extra)
      // AI rozpoznała podpisaną umowę → przypinamy do umowy czekającej na podpis w rejestrze
      const f = file as Record<string, unknown>
      if (f.kind === 'contract' && f.signed === true) {
        await linkScanToRegister(supabase, { companyId: g.companyId, workerId: workerId!, documentId: String(f.id), signed: true, contractNumber: (f.doc_number as string) ?? null, userId: g.userId }).catch(() => null)
      }
      // odczyt AI badań, szkoleń i uprawnień czeka na zatwierdzenie – dopiero wtedy data trafia do kartoteki osoby
      const synced =
        (file as { review_status?: string }).review_status === 'pending'
          ? null
          : await syncWorkerDate({ ...(file as { kind: string; valid_until: string | null; issued_on: string | null }), worker_id: workerId! })
      return NextResponse.json({ file, synced })
    }
    const synced = await syncWorkerDate({ worker_id: workerId!, kind, valid_until: extra.valid_until ?? null, issued_on: extra.issued_on ?? null })
    // Umowa wgrana ze strony Umowy: skan podpisanej zamyka pilnowanie podpisu, niepodpisana je zaczyna
    if (kind === 'contract' && typeof body.signed === 'boolean') {
      const now = new Date().toISOString()
      await supabase
        .from('attendance_workers')
        .update(
          body.signed
            ? { contract_sign_status: 'scanned', contract_sign_since: now }
            : { contract_sign_status: 'to_sign', contract_sign_since: now, contract_sign_reminder_sent_at: null },
        )
        .eq('id', workerId!)
        .eq('company_id', g.companyId)
      // rejestr umów: plik do umowy czekającej na podpis (podpisany skan = status „podpisana”)
      if (body.signed || typeof body.register_id === 'string') {
        await linkScanToRegister(supabase, {
          companyId: g.companyId,
          workerId: workerId!,
          documentId: data.id as string,
          signed: body.signed === true,
          userId: g.userId,
          rowId: typeof body.register_id === 'string' ? body.register_id : null,
        }).catch(() => null)
      }
    }
    return NextResponse.json({ file: data, synced })
  }
  return jsonError(400, 'Nieznana akcja')
}

/** Odczyt AI zapisanego pliku: rodzaj, streszczenie, co zrobić, termin; ważne pisma powiadamiają księgową. */
async function analyzeStored(doc: Record<string, unknown>, path: string, companyId: string, workerId: string, typed: Record<string, string | null> = {}) {
  const supabase = createServiceRoleClient()
  const [{ data: file }, { data: company }, { data: worker }] = await Promise.all([
    supabase.storage.from(BUCKET).download(path),
    supabase.from('companies').select('name').eq('id', companyId).maybeSingle(),
    supabase.from('attendance_workers').select('first_name, last_name').eq('id', workerId).maybeSingle(),
  ])
  if (!file) return doc
  const r = await readHrDocument({
    bytes: new Uint8Array(await file.arrayBuffer()),
    mime: (doc.mime_type as string) || file.type,
    company: (company?.name as string) || 'firma',
    companyId,
  })
  if (!r.ok) return { ...doc, ai_summary: r.note }
  // badania: bez streszczenia i kroków (tylko ważność); L4: bez kodów chorób i rozpoznań
  const clean = sanitizeReading(r.doc_kind, r)
  // dokumenty dodatkowe (badania, BHP, uprawnienia…) odczytane przez AI czekają na zatwierdzenie przez osobę z Kadr,
  // chyba że wszystkie dane wpisano ręcznie
  const typedAll = ['issued_on', 'valid_until'].every(k => typed[k])
  const review = isExtraKind(r.doc_kind) && !typedAll ? { review_status: 'pending', ai_proposal: proposalOf(r) } : {}
  const patch = {
    kind: r.doc_kind,
    signed: r.doc_kind === 'contract' && r.signed_by_both,
    ai_summary: clean.summary,
    ai_actions: clean.actions.length ? clean.actions : null,
    ...review,
    ai_deadline: r.deadline,
    important: r.important,
    // to, co wpisano ręcznie, ma pierwszeństwo przed odczytem
    title: typed.title ?? r.title,
    doc_number: typed.doc_number ?? r.doc_number,
    issued_on: typed.issued_on ?? r.issued_on,
    valid_until: typed.valid_until ?? r.valid_until,
  }
  const { data: updated } = await supabase.from('attendance_worker_documents').update(patch).eq('id', doc.id as string).select(DOC_COLUMNS).single()
  if (r.important) {
    await notifyImportantDocument({
      companyId,
      documentId: doc.id as string,
      workerName: worker ? `${worker.first_name} ${worker.last_name}` : 'pracownik',
      kind: r.doc_kind,
      summary: clean.summary,
      actions: clean.actions,
      deadline: r.deadline,
    })
  }
  return updated ?? { ...doc, ...patch }
}

/**
 * PATCH { id, handled?: boolean, kind?: string, title?, doc_number?, issued_on?, valid_until?, notes?, review?: 'approve' | 'reject' }
 * → oznacz pismo jako załatwione, popraw rodzaj albo dane dokumentu (nazwa, numer, daty ważności, uwagi),
 *   zatwierdź albo odrzuć dane odczytane przez AI (osoba z uprawnieniem „Kadry i płace”).
 */
export async function PATCH(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const g = await docAccess(typeof body.id === 'string' ? body.id : null)
  if (g.error) return g.error
  const auth = await requireHrAccess(g.doc.company_id as string)
  if (auth.error) return auth.error
  const patch: Record<string, unknown> = {}
  if (typeof body.handled === 'boolean') Object.assign(patch, { handled_at: body.handled ? new Date().toISOString() : null, handled_by: body.handled ? auth.access.user.id : null })
  if (typeof body.kind === 'string' && KINDS.includes(body.kind)) {
    if (RETAINED_KINDS.includes(g.doc.kind as string) && !RETAINED_KINDS.includes(body.kind) && !canDeleteDocument(g.doc as { kind: string; created_at: string }))
      return jsonError(409, 'Rodzaju tej umowy nie można już zmienić: dokumentację pracowniczą przechowujemy 10 lat')
    patch.kind = body.kind
    // umowa nie jest pismem „do obsługi”; jej datą jest koniec umowy z kartoteki
    if (body.kind === 'contract' || body.kind === 'annex') {
      const { data: w } = await createServiceRoleClient().from('attendance_workers').select('contract_end').eq('id', g.doc.worker_id as string).maybeSingle()
      Object.assign(patch, { important: false, ai_deadline: (w?.contract_end as string | null) ?? null })
    }
  }
  const extra = extraFields(body)
  Object.assign(patch, extra)
  // nowa data ważności = przypomnienia liczone od nowa
  if ('valid_until' in extra && extra.valid_until !== g.doc.valid_until)
    Object.assign(patch, { expiry_reminder_month_sent_at: null, expiry_reminder_2w_sent_at: null, expiry_reminder_week_sent_at: null })
  if (body.review === 'approve' || body.review === 'reject')
    Object.assign(patch, { review_status: body.review === 'approve' ? 'approved' : 'rejected', reviewed_by: auth.access.user.id, reviewed_at: new Date().toISOString() })
  if (!Object.keys(patch).length) return jsonError(400, 'Brak zmian')
  const { data, error } = await createServiceRoleClient().from('attendance_worker_documents').update(patch).eq('id', g.doc.id).select(DOC_COLUMNS).single()
  if (error) return jsonError(500, 'Nie udało się zapisać zmian')
  // niezatwierdzony albo odrzucony odczyt AI nie zmienia dat w kartotece osoby
  const synced = data.replaced_by || data.review_status !== 'approved' ? null : await syncWorkerDate(data as { worker_id: string; kind: string; valid_until: string | null; issued_on: string | null })
  return NextResponse.json({ file: data, synced })
}

export async function DELETE(request: NextRequest) {
  const g = await docAccess(request.nextUrl.searchParams.get('id'))
  if (g.error) return g.error
  // Dokumentacja pracownicza (umowy, aneksy, wypowiedzenia, świadectwa pracy) jest przechowywana 10 lat;
  // usunąć można tylko plik wgrany przez pomyłkę w ciągu doby.
  if (!canDeleteDocument(g.doc as { kind: string; created_at: string }))
    return jsonError(409, `Tego dokumentu nie można usunąć: dokumentację pracowniczą przechowujemy ${RETENTION_YEARS} lat. Jeśli to pomyłka, zmień jego rodzaj albo dodaj poprawny plik.`)
  const supabase = createServiceRoleClient()
  // dokument, który był zastąpiony tym plikiem, wraca jako aktualny
  await supabase.from('attendance_worker_documents').update({ replaced_by: null }).eq('replaced_by', g.doc.id)
  const { error } = await supabase.from('attendance_worker_documents').delete().eq('id', g.doc.id)
  if (error) return jsonError(500, 'Nie udało się usunąć dokumentu')
  await supabase.storage.from(BUCKET).remove([g.doc.storage_path as string])
  return NextResponse.json({ success: true })
}

async function makeSignable(doc: { id: string; storage_path: string; mime_type: string | null; e_signatures: number | null }) {
  if (doc.e_signatures || (doc.mime_type && doc.mime_type !== 'application/pdf')) return
  const supabase = createServiceRoleClient()
  const { data: blob } = await supabase.storage.from(BUCKET).download(doc.storage_path)
  if (!blob) return
  const bytes = new Uint8Array(await blob.arrayBuffer())
  const sig = countSignatures(bytes)
  if (sig.format !== 'pdf' || sig.count > 0) return
  const text = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('latin1')
  if (!text.includes('/Encrypt') && !text.includes('/ObjStm') && /\/ID\s*\[/.test(text)) return
  try {
    const fixed = await rewriteCompatible(bytes)
    if (!fixed) return console.error('[hr-documents] PDF do podpisu: nie da się zdjąć zabezpieczenia', doc.id)
    const { error } = await supabase.storage.from(BUCKET).update(doc.storage_path, fixed, { contentType: 'application/pdf', upsert: true })
    if (error) return console.error('[hr-documents] PDF do podpisu: zapis', error.message)
    await supabase.from('attendance_worker_documents').update({ size_bytes: fixed.length }).eq('id', doc.id)
  } catch (e) {
    console.error('[hr-documents] przepisanie PDF do podpisu:', (e as Error).message)
  }
}
