import crypto from 'crypto'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getCompanyModules } from '@/lib/modules/server'
import { withCompany } from '@/lib/company-link'
import { HR_CONTRACT_TYPES, readHrDocument } from './ai'
import { RT } from './register-texts'
import {
  fieldList,
  findWorker,
  isContractCommand,
  looksLikeAnswer,
  mergeParams,
  parseContractText,
  saysSigned,
  type ContractParams,
  type RegisterKind,
} from './register'
import {
  HR_BUCKET,
  WORKER_COLS,
  createAnnex,
  createDraft,
  latestSignedContract,
  linkScanToRegister,
  openChatDraft,
  safeFileName,
  todayLocal,
  updateDraftParams,
  type RegisterRow,
  type WorkerRow,
} from './register-server'
import { allRows } from '@/lib/supabase/fetch-all'

/**
 * Umowy pracownicze z rozmowy (WhatsApp i czat MiSKi w aplikacji):
 *  – „przygotuj umowę o pracę dla Jana Kowalskiego od 1.01 …” → projekt w rejestrze, dopytanie o brakujące dane,
 *  – odpowiedź z danymi („stanowisko magazynier, 5200 zł…”) uzupełnia ostatni projekt tej osoby (2 h),
 *  – „aneks dla Jana Kowalskiego: wynagrodzenie 6000 od 1.02” → projekt aneksu do podpisanej umowy,
 *  – plik z dopiskiem „podpisana umowa” → skan w dokumentach właściwej osoby i firmy, umowa „podpisana”.
 * Projekt nigdy nie jest zatwierdzany ani podpisywany z rozmowy – zatwierdza człowiek w panelu (Kadry → Umowy).
 */

type Source = 'whatsapp' | 'miska'

export interface ChatUser {
  companyId: string
  userId: string
  /** uprawnienie „Kadry i płace” w tej firmie (albo superadmin) */
  canHr: boolean
  source: Source
}

const appUrl = () => (process.env.NEXT_PUBLIC_APP_URL || 'https://mojasuperksiegowa.pl').replace(/\/$/, '')
const draftLink = (u: ChatUser, id: string) =>
  u.source === 'miska' ? `/hr/contracts?draft=${id}` : withCompany(`${appUrl()}/hr/contracts?draft=${id}`, u.companyId)

async function hrOff(companyId: string) {
  const flags = await getCompanyModules(companyId)
  return !flags.hr
}

async function companyWorkers(companyId: string) {
  const { data } = await allRows(
    createServiceRoleClient()
      .from('attendance_workers')
      .select(`${WORKER_COLS}, contract_type`)
      .eq('company_id', companyId),
  )
  return (data ?? []) as (WorkerRow & { contract_type: string | null })[]
}

const fullName = (w: { first_name: string; last_name: string }) => `${w.first_name} ${w.last_name}`

function replyFor(u: ChatUser, row: RegisterRow, worker: WorkerRow, first: boolean) {
  const kindLabel = row.doc_type === 'annex' ? RT.docType.annex : RT.kind[row.kind]
  if (row.missing.length)
    return first
      ? RT.chat.ask(fieldList(row.missing), kindLabel, fullName(worker))
      : RT.chat.askMore(fieldList(row.missing))
  const link = draftLink(u, row.id)
  const msg =
    row.doc_type === 'annex'
      ? RT.chat.annexReady(row.number ?? '', fullName(worker), link)
      : RT.chat.ready(kindLabel, row.number ?? '', fullName(worker), link)
  return row.legal_review ? `${msg}\n${RT.chat.legalNote}` : msg
}

/** Czy wiadomość może być dla nas (tanio, bez bazy) – polecenie albo odpowiedź z danymi. */
export const mayBeContractChat = (normalized: string) => isContractCommand(normalized) || looksLikeAnswer(normalized)

/** Polecenie albo odpowiedź w rozmowie. null = wiadomość nie dotyczy umów. */
export async function handleContractChat(u: ChatUser, text: string): Promise<string | null> {
  const command = isContractCommand(text)
  const db = createServiceRoleClient()
  const today = todayLocal()

  if (!command) {
    if (!looksLikeAnswer(text) || !u.canHr) return null
    const draft = await openChatDraft(db, u.companyId, u.userId)
    if (!draft) return null
    const { params } = parseContractText(text, today)
    // w aneksie data „od” to dzień, od którego obowiązuje aneks
    if (draft.doc_type === 'annex' && params.start && !params.effective) {
      params.effective = params.start
      delete params.start
    }
    if (!Object.keys(params).length) return null
    const workers = await companyWorkers(u.companyId)
    const worker = workers.find(w => w.id === draft.worker_id) ?? null
    if (!worker) return null
    try {
      const row = await updateDraftParams(db, draft, mergeParams(draft.params, params), worker)
      return replyFor(u, row, worker, false)
    } catch {
      return RT.chat.error
    }
  }

  if (!u.canHr) return RT.chat.forbidden
  if (await hrOff(u.companyId)) return RT.chat.moduleOff
  const workers = await companyWorkers(u.companyId)
  if (!workers.length) return RT.chat.noWorkers
  const worker = findWorker(text, workers)
  if (!worker) {
    const sample = workers
      .filter(w => w.active)
      .slice(0, 3)
      .map(w => `„${fullName(w)}”`)
      .join(', ')
    return RT.chat.whichWorker(sample)
  }
  const parsed = parseContractText(text, today)

  try {
    if (parsed.annex) {
      const contract = await latestSignedContract(db, u.companyId, worker.id)
      if (!contract) return RT.chat.noContractForAnnex(fullName(worker))
      const params: ContractParams = { ...parsed.params }
      if (params.start && !params.effective) {
        params.effective = params.start
        delete params.start
      }
      const row = await createAnnex(db, {
        companyId: u.companyId,
        userId: u.userId,
        contract,
        params,
        source: u.source,
      })
      return replyFor(u, row, worker, true)
    }
    const fromCard =
      worker.contract_type === 'employment_contract' || worker.contract_type === 'civil_law'
        ? (worker.contract_type as RegisterKind)
        : null
    const kind = parsed.kind ?? fromCard
    if (!kind) return RT.chat.whichKind
    const row = await createDraft(db, {
      companyId: u.companyId,
      userId: u.userId,
      worker,
      kind,
      params: parsed.params,
      source: u.source,
    })
    return replyFor(u, row, worker, true)
  } catch (e) {
    console.error('[hr-contract-chat]', e instanceof Error ? e.message : e)
    return RT.chat.error
  }
}

export interface ChatFile {
  bytes: Uint8Array
  contentType: string
  name: string
}

/**
 * Skan (zdjęcie / PDF) podpisanej umowy z rozmowy: rozpoznaje osobę (numer umowy, PESEL, imię i nazwisko z pliku
 * albo z dopisku), zapisuje plik w jej dokumentach i przypina do umowy czekającej na podpis.
 * Zwraca odpowiedź albo null, gdy nie rozpoznano osoby (wtedy plik idzie zwykłą drogą do „Moje dokumenty”).
 */
export async function handleContractScan(
  u: ChatUser,
  file: ChatFile,
  caption: string,
  opts: { onlyContracts?: boolean } = {},
): Promise<string | null> {
  if (!u.canHr) return null
  if (!HR_CONTRACT_TYPES.includes(file.contentType)) return RT.chat.scanUnsupported
  const db = createServiceRoleClient()
  const [{ data: company }, workers, { data: pending }] = await Promise.all([
    db.from('companies').select('name').eq('id', u.companyId).maybeSingle(),
    companyWorkers(u.companyId),
    db
      .from('hr_contract_register')
      .select('id, worker_id, number')
      .eq('company_id', u.companyId)
      .eq('status', 'to_sign')
      .limit(500),
  ])
  if (!workers.length) return null
  const reading = await readHrDocument({
    bytes: file.bytes,
    mime: file.contentType,
    company: (company?.name as string) || 'firma',
    companyId: u.companyId,
  })
  // zdjęcie bez opisu (odpowiedź na przypomnienie): tylko gdy AI widzi umowę – inaczej to zwykły dokument
  if (opts.onlyContracts && !reading.is_contract) return null
  const key = (s: string | null | undefined) => (s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
  const byNumber = reading.contract_number
    ? (pending ?? []).filter(p => key(p.number as string) === key(reading.contract_number))
    : []
  let worker: WorkerRow | null = null
  if (byNumber.length === 1) worker = workers.find(w => w.id === byNumber[0].worker_id) ?? null
  if (!worker && reading.pesel) worker = workers.find(w => w.pesel === reading.pesel) ?? null
  if (!worker) worker = findWorker(caption, workers)
  if (!worker && (reading.first_name || reading.last_name))
    worker = findWorker(`${reading.first_name ?? ''} ${reading.last_name ?? ''}`, workers)
  if (!worker) return null

  const signed = reading.signed_by_both || saysSigned(caption)
  const ext = file.contentType === 'application/pdf' ? 'pdf' : file.contentType.split('/')[1] || 'jpg'
  const name = safeFileName(file.name || `umowa-${fullName(worker)}.${ext}`).slice(-120) || `umowa.${ext}`
  const storagePath = `hr/${u.companyId}/${worker.id}/${crypto.randomUUID().slice(0, 8)}/${name}`
  const { error: upErr } = await db.storage
    .from(HR_BUCKET)
    .upload(storagePath, file.bytes, { contentType: file.contentType })
  if (upErr) return RT.chat.error
  const { data: doc, error } = await db
    .from('attendance_worker_documents')
    .insert({
      company_id: u.companyId,
      worker_id: worker.id,
      name,
      kind: 'contract',
      storage_path: storagePath,
      mime_type: file.contentType,
      size_bytes: file.bytes.length,
      signed,
      ai_summary: reading.summary ? `${reading.summary} (${RT.source[u.source]})` : RT.source[u.source],
      doc_number: reading.contract_number,
      created_by: u.userId,
    })
    .select('id')
    .single()
  if (error || !doc) {
    await db.storage.from(HR_BUCKET).remove([storagePath])
    return RT.chat.error
  }
  const row = await linkScanToRegister(db, {
    companyId: u.companyId,
    workerId: worker.id,
    documentId: doc.id as string,
    signed,
    contractNumber: reading.contract_number,
    userId: u.userId,
  }).catch(() => null)
  if (!row) {
    if (signed) {
      await db
        .from('attendance_workers')
        .update({ contract_sign_status: 'scanned', contract_sign_since: new Date().toISOString() })
        .eq('id', worker.id)
        .eq('company_id', u.companyId)
    }
    return RT.chat.scanWorkerOnly(fullName(worker))
  }
  if (!signed) return RT.chat.scanUnsigned(fullName(worker), row.number ?? '')
  return row.doc_type === 'annex'
    ? RT.chat.scanAssignedAnnex(fullName(worker), row.number ?? '')
    : RT.chat.scanAssigned(fullName(worker), row.number ?? '')
}
