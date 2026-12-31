import crypto from 'crypto'
import fs from 'fs/promises'
import path from 'path'
import { logSignEvent } from '@/lib/hr/contracts/sign-reminders'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { buildContractPdf } from './generator'
import {
  builtinTemplate,
  contractValues,
  fillTemplate,
  formatAddress,
  isFemale,
  nextContractNumber,
  type ContractData,
} from './templates'
import { annexBody, annexChangeText, annexNumber, RT } from './register-texts'
import {
  applyAnnex,
  dmy,
  employmentKindOf,
  missingFor,
  missingForAnnex,
  money,
  nextAnnexIndex,
  type ContractParams,
  type RegisterKind,
  type StoredStatus,
} from './register'

/**
 * Rejestr umów i aneksów – zapis w bazie, PDF, skany. Wszystko zawsze w obrębie jednej firmy (company_id);
 * uprawnienie „Kadry i płace” sprawdzają trasy API, akcja WhatsApp i polecenie MiSKi przed wywołaniem.
 */

type Db = ReturnType<typeof createServiceRoleClient>
export const HR_BUCKET = 'invoice-attachments'

export interface RegisterRow {
  id: string
  company_id: string
  worker_id: string
  parent_id: string | null
  doc_type: 'contract' | 'annex'
  kind: RegisterKind
  number: string | null
  status: StoredStatus
  start_date: string | null
  end_date: string | null
  params: ContractParams
  missing: string[]
  template_id: string | null
  template_name: string | null
  legal_review: boolean
  body: string | null
  filled_text: string | null
  pdf_document_id: string | null
  scan_document_id: string | null
  source: 'web' | 'whatsapp' | 'miska'
  created_by: string | null
  approved_by: string | null
  approved_at: string | null
  signed_at: string | null
  terminated_at: string | null
  created_at: string
  updated_at: string
}

export interface WorkerRow {
  id: string
  company_id: string
  first_name: string
  last_name: string
  pesel: string | null
  address: string | null
  active: boolean
  position: string | null
  hourly_rate: number | null
  contract_number: string | null
  contract_start: string | null
  contract_end: string | null
}

export const WORKER_COLS =
  'id, company_id, first_name, last_name, pesel, address, active, position, hourly_rate, contract_number, contract_start, contract_end'

export function todayLocal(now = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: RT.locale === 'uk-UA' ? 'Europe/Kyiv' : RT.locale === 'sk-SK' ? 'Europe/Bratislava' : 'Europe/Kyiv',
  }).format(now)
}

let fontCache: { regular: Uint8Array; bold: Uint8Array } | null = null
export async function contractFonts() {
  if (fontCache) return fontCache
  const dir = path.join(process.cwd(), 'lib/hr/contracts/fonts')
  const [regular, bold] = await Promise.all([
    fs.readFile(path.join(dir, 'LiberationSans-Regular.ttf')),
    fs.readFile(path.join(dir, 'LiberationSans-Bold.ttf')),
  ])
  fontCache = { regular, bold }
  return fontCache
}

/** Adres firmy w jednej linii. */
export function companyAddress(c: Record<string, unknown>) {
  return (formatAddress(c.address as string | null) ||
    [c.street, [c.postal_code, c.city].filter(Boolean).join(' ')].filter(Boolean).join(', ')) as string
}

export const safeFileName = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l')
    .replace(/Ł/g, 'L')
    .replace(/[^\w.-]+/g, '_')
    .replace(/_+/g, '_')

async function loadCompany(db: Db, companyId: string) {
  const { data } = await db
    .from('companies')
    .select('name, nip, regon, address, street, city, postal_code')
    .eq('id', companyId)
    .maybeSingle()
  return data as Record<string, unknown> | null
}

export async function loadWorker(db: Db, companyId: string, workerId: string) {
  const { data } = await db
    .from('attendance_workers')
    .select(WORKER_COLS)
    .eq('id', workerId)
    .eq('company_id', companyId)
    .maybeSingle()
  return (data as WorkerRow | null) ?? null
}

export async function loadRow(db: Db, companyId: string, id: string) {
  const { data } = await db
    .from('hr_contract_register')
    .select('*')
    .eq('id', id)
    .eq('company_id', companyId)
    .maybeSingle()
  return (data as RegisterRow | null) ?? null
}

/** Kolejny numer: z kartoteki i z rejestru (żeby projekty nie dostawały tego samego numeru). */
export async function nextNumber(db: Db, companyId: string, kind: RegisterKind, today = todayLocal()) {
  const [{ data: ws }, { data: rs }] = await Promise.all([
    db.from('attendance_workers').select('contract_number').eq('company_id', companyId),
    db.from('hr_contract_register').select('number').eq('company_id', companyId).eq('doc_type', 'contract'),
  ])
  const all = [
    ...(ws ?? []).map(w => w.contract_number as string | null),
    ...(rs ?? []).map(r => r.number as string | null),
  ]
  return nextContractNumber(all, Number(today.slice(0, 4)), kind)
}

/** Szablon do umowy z rozmowy: najnowszy zatwierdzony szablon firmy tego rodzaju, inaczej wzór programu. */
export async function pickTemplate(db: Db, companyId: string, kind: RegisterKind) {
  const { data } = await db
    .from('hr_contract_templates')
    .select('id, name, body, approved_at')
    .eq('company_id', companyId)
    .eq('kind', kind)
    .not('approved_at', 'is', null)
    .order('approved_at', { ascending: false })
    .limit(1)
  const t = data?.[0]
  if (t) return { id: t.id as string, name: t.name as string, body: t.body as string, legal_review: false }
  const b = builtinTemplate(kind)
  return { id: b.id, name: b.name, body: b.body, legal_review: true }
}

/** Czy szablon wolno użyć do umowy do podpisu: wzór programu (z oznaczeniem) albo zatwierdzony szablon firmy. */
export async function templateStatus(db: Db, companyId: string, templateId: string | null | undefined) {
  if (!templateId || templateId.startsWith('builtin:')) return { ok: true, legal_review: true }
  const { data } = await db
    .from('hr_contract_templates')
    .select('approved_at')
    .eq('id', templateId)
    .eq('company_id', companyId)
    .maybeSingle()
  if (!data) return { ok: true, legal_review: true }
  return { ok: !!data.approved_at, legal_review: false }
}

export function missingOf(row: Pick<RegisterRow, 'doc_type' | 'kind' | 'params'>, worker: WorkerRow | null) {
  return row.doc_type === 'annex' ? missingForAnnex(row.params) : missingFor(row.kind, row.params, worker)
}

/** Nowy projekt umowy (status „projekt”). */
export async function createDraft(
  db: Db,
  a: {
    companyId: string
    userId: string
    worker: WorkerRow
    kind: RegisterKind
    params: ContractParams
    source: RegisterRow['source']
    template?: { id: string; name: string; body: string; legal_review: boolean } | null
    filledText?: string | null
  },
): Promise<RegisterRow> {
  const company = await loadCompany(db, a.companyId)
  const today = todayLocal()
  const template = a.template ?? (await pickTemplate(db, a.companyId, a.kind))
  const params: ContractParams = {
    contract_date: today,
    place: (company?.city as string) || '',
    payment: 'transfer',
    payment_days: 7,
    ...a.params,
  }
  const autoNumber = !params.number
  if (!params.number) params.number = await nextNumber(db, a.companyId, a.kind, today)
  if (a.kind === 'employment_contract') params.employment_kind = employmentKindOf(params)
  const missing = missingFor(a.kind, params, a.worker)
  // Numer jest unikalny w firmie (migracja 289). Dwie osoby naraz: druga dostaje kolejny wolny numer.
  for (let attempt = 0; ; attempt++) {
    const r = await insertDraft(db, a, params, missing, template)
    if (!r.error && r.data) return r.data as RegisterRow
    const duplicate = r.error?.code === '23505' || /uq_hr_contract_register_number/.test(r.error?.message ?? '')
    if (!duplicate) throw new Error(r.error?.message ?? 'insert failed')
    if (!autoNumber) throw new Error(`Umowa o numerze ${params.number} już istnieje w tej firmie – podaj inny numer`)
    if (attempt >= 4) throw new Error('Nie udało się nadać numeru umowy, spróbuj ponownie')
    params.number = await nextNumber(db, a.companyId, a.kind, today)
  }
}

function insertDraft(
  db: Db,
  a: Parameters<typeof createDraft>[1],
  params: ContractParams,
  missing: ReturnType<typeof missingFor>,
  template: { id: string; name: string; body: string; legal_review: boolean },
) {
  return db
    .from('hr_contract_register')
    .insert({
      company_id: a.companyId,
      worker_id: a.worker.id,
      doc_type: 'contract',
      kind: a.kind,
      number: params.number,
      status: 'draft',
      start_date: params.start ?? null,
      end_date: params.indefinite ? null : (params.end ?? null),
      params,
      missing,
      template_id: template.id,
      template_name: template.name,
      legal_review: template.legal_review,
      body: template.body,
      filled_text: a.filledText ?? null,
      source: a.source,
      created_by: a.userId,
    })
    .select('*')
    .single()
}

/** Projekt aneksu do podpisanej umowy. */
export async function createAnnex(
  db: Db,
  a: {
    companyId: string
    userId: string
    contract: RegisterRow
    params: ContractParams
    source: RegisterRow['source']
  },
) {
  const { data: siblings } = await db.from('hr_contract_register').select('number').eq('parent_id', a.contract.id)
  const number = annexNumber(a.contract.number ?? '', nextAnnexIndex((siblings ?? []).map(s => s.number as string)))
  const params: ContractParams = {
    contract_date: todayLocal(),
    place: a.contract.params.place,
    representative: a.contract.params.representative,
    ...a.params,
  }
  const { data, error } = await db
    .from('hr_contract_register')
    .insert({
      company_id: a.companyId,
      worker_id: a.contract.worker_id,
      parent_id: a.contract.id,
      doc_type: 'annex',
      kind: a.contract.kind,
      number,
      status: 'draft',
      start_date: params.effective ?? null,
      end_date: params.indefinite ? null : (params.end ?? null),
      params,
      missing: missingForAnnex(params),
      template_id: 'builtin:annex',
      template_name: RT.docType.annex,
      legal_review: true,
      source: a.source,
      created_by: a.userId,
    })
    .select('*')
    .single()
  if (error || !data) throw new Error(error?.message ?? 'insert failed')
  return data as RegisterRow
}

/** Uzupełnia projekt nowymi danymi (z formularza albo odpowiedzi w rozmowie). */
export async function updateDraftParams(db: Db, row: RegisterRow, params: ContractParams, worker: WorkerRow | null) {
  const next = { ...row, params }
  if (row.doc_type === 'contract' && row.kind === 'employment_contract')
    params.employment_kind = employmentKindOf(params)
  const missing = missingOf(next, worker)
  const { data, error } = await db
    .from('hr_contract_register')
    .update({
      params,
      missing,
      start_date: row.doc_type === 'annex' ? (params.effective ?? null) : (params.start ?? null),
      end_date: params.indefinite ? null : (params.end ?? null),
      // ręcznie zmieniona treść nie zna nowych danych – wracamy do szablonu
      filled_text: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', row.id)
    .eq('company_id', row.company_id)
    .eq('status', 'draft')
    .select('*')
    .maybeSingle()
  if (error || !data) throw new Error(error?.message ?? 'update failed')
  return data as RegisterRow
}

/** Gotowa treść umowy / aneksu i PDF (projekt z napisem „PROJEKT”). */
export async function renderRow(db: Db, row: RegisterRow, opts: { draft?: boolean } = {}) {
  const [company, worker] = await Promise.all([
    loadCompany(db, row.company_id),
    loadWorker(db, row.company_id, row.worker_id),
  ])
  if (!company || !worker) throw new Error(RT.errors.noWorker)
  const p = row.params
  const address = companyAddress(company)
  const pesel = worker.pesel || p.pesel || null
  const workerAddress = worker.address || p.address || null
  let text: string
  let title: string
  if (row.doc_type === 'annex') {
    const parent = row.parent_id ? await loadRow(db, row.company_id, row.parent_id) : null
    const changes: string[] = []
    if (p.position?.trim()) changes.push(annexChangeText.position(p.position.trim()))
    if (Number(p.salary) > 0) changes.push(annexChangeText.salary(money(Number(p.salary))))
    if (Number(p.hourly_rate) > 0) changes.push(annexChangeText.hourly_rate(money(Number(p.hourly_rate))))
    if (p.work_time?.trim()) changes.push(annexChangeText.work_time(p.work_time.trim()))
    if (p.workplace?.trim()) changes.push(annexChangeText.workplace(p.workplace.trim()))
    if (p.end || p.indefinite) changes.push(annexChangeText.end(p.indefinite ? null : dmy(p.end)))
    text =
      row.filled_text ??
      annexBody({
        number: row.number ?? '',
        contractNumber: parent?.number ?? '',
        contractDate: dmy(parent?.params.contract_date),
        kind: row.kind,
        date: dmy(p.contract_date) || dmy(todayLocal()),
        place: p.place ?? '',
        company: (company.name as string) ?? '',
        companyAddress: address,
        companyTaxId: (company.nip as string) || null,
        representative: p.representative ?? '',
        worker: `${worker.first_name} ${worker.last_name}`,
        workerAddress: workerAddress ?? '',
        effective: dmy(p.effective),
        changes,
      })
    title = `${RT.docType.annex} ${row.number ?? ''}`
  } else {
    const data: ContractData = {
      kind: row.kind,
      number: row.number ?? '',
      contract_date: p.contract_date ?? todayLocal(),
      place: p.place ?? '',
      company: {
        name: (company.name as string) ?? '',
        address,
        nip: (company.nip as string) || null,
        representative: p.representative ?? '',
      },
      worker: { first_name: worker.first_name, last_name: worker.last_name, address: workerAddress, pesel },
      start: p.start ?? '',
      end: p.indefinite ? null : (p.end ?? null),
      payment: p.payment ?? 'transfer',
      subject: p.subject,
      hourly_rate: Number(p.hourly_rate) > 0 ? Number(p.hourly_rate) : null,
      payment_days: p.payment_days ?? 7,
      employment_kind: employmentKindOf(p),
      position: p.position,
      work_time: p.work_time,
      workplace: p.workplace,
      salary: Number(p.salary) > 0 ? Number(p.salary) : null,
    }
    text =
      row.filled_text ?? fillTemplate(row.body ?? builtinTemplate(row.kind).body, contractValues(data), isFemale(pesel))
    title = `${RT.kind[row.kind]} nr ${row.number ?? ''}`
  }
  const { bytes } = await buildContractPdf(
    text,
    { name: (company.name as string) ?? '', address, nip: (company.nip as string) || null, title },
    await contractFonts(),
    {
      watermark: opts.draft ? RT.draftWatermark : null,
    },
  )
  const label = row.doc_type === 'annex' ? RT.docType.annex : RT.kind[row.kind]
  const fileName = `${safeFileName(label.replace(/ /g, '_'))}_${safeFileName(row.number ?? '')}_${safeFileName(`${worker.last_name}_${worker.first_name}`)}.pdf`
  return { bytes, fileName, text, worker }
}

/** Zapisuje PDF w dokumentach osoby (attendance_worker_documents, rodzaj „umowa”, niepodpisany). */
export async function storeWorkerPdf(
  db: Db,
  a: { companyId: string; workerId: string; bytes: Uint8Array; fileName: string; summary: string; userId: string },
) {
  const storagePath = `hr/${a.companyId}/${a.workerId}/${crypto.randomUUID().slice(0, 8)}/${a.fileName}`
  const { error: upErr } = await db.storage
    .from(HR_BUCKET)
    .upload(storagePath, a.bytes, { contentType: 'application/pdf' })
  if (upErr) throw new Error('upload')
  const { data: doc, error } = await db
    .from('attendance_worker_documents')
    .insert({
      company_id: a.companyId,
      worker_id: a.workerId,
      name: a.fileName,
      kind: 'contract',
      storage_path: storagePath,
      mime_type: 'application/pdf',
      size_bytes: a.bytes.length,
      signed: false,
      ai_summary: a.summary,
      created_by: a.userId,
    })
    .select('id')
    .single()
  if (error || !doc) {
    await db.storage.from(HR_BUCKET).remove([storagePath])
    throw new Error('document')
  }
  return doc.id as string
}

/** Dane umowy przenoszone do kartoteki osoby (od nich liczą się przypomnienia o końcu umowy i rachunki). */
export function workerContractPatch(row: Pick<RegisterRow, 'kind' | 'number' | 'params'>, worker: WorkerRow | null) {
  const p = row.params
  const now = new Date().toISOString()
  return {
    contract_number: row.number,
    contract_date: p.contract_date ?? null,
    contract_start: p.start ?? null,
    contract_end: p.indefinite ? null : (p.end ?? null),
    contract_type: row.kind,
    ...(row.kind === 'civil_law' && Number(p.hourly_rate) > 0 ? { hourly_rate: Number(p.hourly_rate) } : {}),
    ...(row.kind === 'employment_contract' && p.position ? { position: p.position } : {}),
    ...(worker && !worker.pesel && p.pesel ? { pesel: p.pesel } : {}),
    ...(worker && !worker.address && p.address ? { address: p.address } : {}),
    contract_reminder_month_sent_at: null,
    contract_reminder_week_sent_at: null,
    updated_at: now,
  }
}

/**
 * Zatwierdzenie projektu: PDF do dokumentów osoby, kartoteka uzupełniona, status „do podpisania”.
 * Umowa NIE jest podpisana – podpis potwierdza dopiero skan albo ręczne oznaczenie.
 */
export async function approveRow(db: Db, row: RegisterRow, userId: string) {
  const worker = await loadWorker(db, row.company_id, row.worker_id)
  const missing = missingOf(row, worker)
  if (missing.length) return { error: 'missing' as const, missing }
  const t = await templateStatus(db, row.company_id, row.template_id)
  if (!t.ok) return { error: 'template' as const, missing: [] }
  const { bytes, fileName } = await renderRow(db, row)
  const p = row.params
  const label = row.doc_type === 'annex' ? RT.docType.annex : RT.kind[row.kind]
  const summary =
    row.doc_type === 'annex'
      ? `${label} ${row.number} (${RT.source[row.source]}), od ${dmy(p.effective)}.`
      : `${label} nr ${row.number} (${RT.source[row.source]}), od ${dmy(p.start)}${p.end && !p.indefinite ? ` do ${dmy(p.end)}` : ` – ${RT.indefinite}`}.`
  const docId = await storeWorkerPdf(db, {
    companyId: row.company_id,
    workerId: row.worker_id,
    bytes,
    fileName,
    summary,
    userId,
  })
  const now = new Date().toISOString()
  const { data, error } = await db
    .from('hr_contract_register')
    .update({
      status: 'to_sign',
      pdf_document_id: docId,
      approved_by: userId,
      approved_at: now,
      missing: [],
      legal_review: t.legal_review,
      updated_at: now,
    })
    .eq('id', row.id)
    .eq('company_id', row.company_id)
    .eq('status', 'draft')
    .select('*')
    .maybeSingle()
  if (error || !data) throw new Error(error?.message ?? 'approve failed')
  const sign = { contract_sign_status: 'to_sign', contract_sign_since: now, contract_sign_reminder_sent_at: null }
  // aneks zmienia kartotekę dopiero po podpisaniu; umowa – od razu (jak dotychczasowy generator)
  const patch =
    row.doc_type === 'annex' ? { ...sign, updated_at: now } : { ...workerContractPatch(row, worker), ...sign }
  await db.from('attendance_workers').update(patch).eq('id', row.worker_id).eq('company_id', row.company_id)
  return { row: data as RegisterRow, documentId: docId, fileName }
}

/** Podpisanie: skan (scanId) albo ręczne oznaczenie. Podpisany aneks zmienia umowę i kartotekę. */
export async function markSigned(db: Db, row: RegisterRow, userId: string | null, scanId: string | null) {
  const now = new Date().toISOString()
  const { data, error } = await db
    .from('hr_contract_register')
    .update({
      status: 'signed',
      signed_at: now,
      signed_by: userId,
      ...(scanId ? { scan_document_id: scanId } : {}),
      updated_at: now,
    })
    .eq('id', row.id)
    .eq('company_id', row.company_id)
    .in('status', ['to_sign', 'draft'])
    .select('*')
    .maybeSingle()
  if (error || !data) return null
  const workerPatch: Record<string, unknown> = {
    contract_sign_status: scanId ? 'scanned' : 'signed',
    contract_sign_since: now,
    updated_at: now,
  }
  if (row.doc_type === 'annex' && row.parent_id) {
    const parent = await loadRow(db, row.company_id, row.parent_id)
    if (parent) {
      const params = applyAnnex(parent.params, row.params)
      await db
        .from('hr_contract_register')
        .update({ params, end_date: params.indefinite ? null : (params.end ?? null), updated_at: now })
        .eq('id', parent.id)
        .eq('company_id', row.company_id)
      const worker = await loadWorker(db, row.company_id, row.worker_id)
      // kartoteka mówi o bieżącej umowie – aneks do starszej umowy jej nie nadpisuje
      if (worker && (!worker.contract_number || worker.contract_number === parent.number)) {
        Object.assign(workerPatch, workerContractPatch({ ...parent, params }, worker))
      }
    }
  }
  await db.from('attendance_workers').update(workerPatch).eq('id', row.worker_id).eq('company_id', row.company_id)
  // skan podpisanej umowy kończy przypomnienia – wpis w historii przypomnień
  if (scanId)
    await logSignEvent(db, {
      companyId: row.company_id,
      workerId: row.worker_id,
      kind: 'done',
      userId,
      prevStatus: 'to_sign',
    }).catch(() => null)
  return data as RegisterRow
}

/**
 * Plik umowy wgrany do dokumentów osoby (panel, „Wgraj umowy”, WhatsApp, MiSKa): przypina go do umowy
 * czekającej na podpis. Podpisany skan → status „podpisana”; bez podpisów tylko dołączamy plik.
 */
export async function linkScanToRegister(
  db: Db,
  a: {
    companyId: string
    workerId: string
    documentId: string
    signed: boolean
    contractNumber?: string | null
    userId?: string | null
    rowId?: string | null
  },
) {
  let q = db
    .from('hr_contract_register')
    .select('*')
    .eq('company_id', a.companyId)
    .eq('worker_id', a.workerId)
    .eq('status', 'to_sign')
    .order('approved_at', { ascending: false })
  if (a.rowId) q = q.eq('id', a.rowId)
  const { data } = await q.limit(20)
  const rows = (data ?? []) as RegisterRow[]
  if (!rows.length) return null
  const key = (s: string | null | undefined) => (s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
  const row = (a.contractNumber && rows.find(r => key(r.number) === key(a.contractNumber))) || rows[0]
  if (a.signed) return markSigned(db, row, a.userId ?? null, a.documentId)
  await db
    .from('hr_contract_register')
    .update({ scan_document_id: a.documentId, updated_at: new Date().toISOString() })
    .eq('id', row.id)
    .eq('company_id', a.companyId)
  return { ...row, scan_document_id: a.documentId }
}

/** Zakończenie (rozwiązanie) umowy przed terminem. */
export async function terminateRow(db: Db, row: RegisterRow, userId: string, date: string) {
  const now = new Date().toISOString()
  const { data, error } = await db
    .from('hr_contract_register')
    .update({ status: 'terminated', terminated_at: date, terminated_by: userId, updated_at: now })
    .eq('id', row.id)
    .eq('company_id', row.company_id)
    .eq('doc_type', 'contract')
    .in('status', ['signed', 'to_sign'])
    .select('*')
    .maybeSingle()
  if (error || !data) return null
  const worker = await loadWorker(db, row.company_id, row.worker_id)
  if (worker && worker.contract_number === row.number) {
    await db
      .from('attendance_workers')
      .update({
        contract_end: date,
        contract_reminder_month_sent_at: null,
        contract_reminder_week_sent_at: null,
        updated_at: now,
      })
      .eq('id', row.worker_id)
      .eq('company_id', row.company_id)
  }
  return data as RegisterRow
}

/** Ostatnia podpisana umowa osoby (do aneksu). */
export async function latestSignedContract(db: Db, companyId: string, workerId: string) {
  const { data } = await db
    .from('hr_contract_register')
    .select('*')
    .eq('company_id', companyId)
    .eq('worker_id', workerId)
    .eq('doc_type', 'contract')
    .eq('status', 'signed')
    .order('start_date', { ascending: false })
    .limit(1)
  return ((data ?? [])[0] as RegisterRow | undefined) ?? null
}

/** Projekt z rozmowy, który czeka na brakujące dane od tej osoby (ostatnie 2 godziny). */
export async function openChatDraft(db: Db, companyId: string, userId: string) {
  const since = new Date(Date.now() - 2 * 3_600_000).toISOString()
  const { data } = await db
    .from('hr_contract_register')
    .select('*')
    .eq('company_id', companyId)
    .eq('created_by', userId)
    .eq('status', 'draft')
    .in('source', ['whatsapp', 'miska'])
    .gte('updated_at', since)
    .order('updated_at', { ascending: false })
    .limit(1)
  const row = ((data ?? [])[0] as RegisterRow | undefined) ?? null
  return row && row.missing?.length ? row : null
}
