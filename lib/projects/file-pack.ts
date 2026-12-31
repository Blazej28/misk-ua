/**
 * „Projekt z maila” – serwer: rozpakowanie paczki, odczyt AI i zapis po decyzji użytkownika.
 * Czyste funkcje: lib/projects/file-pack-core.ts. Trasa: app/api/projects/from-files/route.ts.
 *
 * Źródła plików:
 *   - pliki wysłane z czatu MiSKi do magazynu „upload-staging” (winmail.dat, .eml, .msg albo kilka plików),
 *   - dokumenty już zapisane w „Moich dokumentach” (np. z maila na adres firmy) – po ich id.
 * Krok „analyze” niczego nie zapisuje. Krok „apply” rozpakowuje paczkę jeszcze raz (ta sama kolejność plików),
 * zapisuje wybrane pliki jako dokumenty przypięte do projektu i – gdy użytkownik tak wybrał – zakłada projekt.
 */
import { get as getBlob } from '@vercel/blob'
import { generateText } from '@/lib/ai/private'
import { AiBudgetExceededError, assertAiBudget } from '@/lib/ai/budget'
import { AI_MODELS } from '@/lib/ai/models'
import { recordAiTokens } from '@/lib/billing/usage'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { STAGING_BUCKET } from '@/lib/storage/upload-limits'
import { stagedPathOwnedBy } from '@/lib/storage/upload-staging'
import { putPrivateFile } from '@/lib/storage/private-blob'
import { insertDocuments } from '@/lib/documents/store'
import { fileSha256, findSameFile } from '@/lib/documents/file-hash'
import { scanFileBytes } from '@/lib/email/inbound-guard-core'
import { isTnef, tnefFileMime } from '@/lib/files/tnef'
import { expandEmailFile, EML_MIME, MSG_MIME, TNEF_MIME } from '@/lib/invoicing/inquiry-email'
import { inquiryFileText } from '@/lib/invoicing/offer-ai'
import { projectFields } from '@/lib/invoicing/projects'
import { safeFileName } from '@/lib/utils'
import {
  matchProjects,
  PACK_CONTAINER_EXT,
  PACK_MAX_FILES,
  packDocDescription,
  packPrompt,
  toPackAnalysis,
  type PackAnalysis,
  type PackFileInfo,
  type PackProjectDraft,
} from './file-pack-core'
import { parsePackAi } from './file-pack-schema'
import { todayInCountry } from '@/lib/today'

export interface PackSource {
  /** Plik w magazynie „upload-staging” (z czatu MiSKi) */
  path?: string
  name?: string
  type?: string
  /** Dokument z „Moich dokumentów” */
  documentId?: string
}

interface PackFile {
  name: string
  mime: string
  bytes: Uint8Array
  /** Dokument, z którego plik pochodzi (gdy to już zapisany dokument, a nie plik z paczki) */
  documentId?: string
}

const MAX_FILE_BYTES = 30 * 1024 * 1024
/** Do modelu idą PDF-y skrócone do pierwszych stron i razem najwyżej tyle bajtów */
const AI_PDF_PAGES = 3
const AI_TOTAL_BYTES = 24 * 1024 * 1024
const MODELS = [AI_MODELS.smart, AI_MODELS.fast].filter((m, i, a) => !!m && a.indexOf(m) === i)

const ANY_MIME = (mime: string | null | undefined, name: string) =>
  tnefFileMime({ name, mime: mime && mime !== 'application/octet-stream' ? mime : null })

const isContainer = (f: { name: string; mime: string; bytes: Uint8Array }) =>
  isTnef(f.bytes) || f.mime === MSG_MIME || f.mime === EML_MIME || PACK_CONTAINER_EXT.test(f.name)

export class PackError extends Error {}

/** Pobiera pliki źródłowe (z magazynu albo z dokumentów firmy). Rzuca PackError z komunikatem dla użytkownika. */
async function loadSources(companyId: string, userId: string, sources: PackSource[]): Promise<PackFile[]> {
  const db = createServiceRoleClient()
  const out: PackFile[] = []
  for (const s of sources.slice(0, PACK_MAX_FILES)) {
    if (s.documentId) {
      const { data: d } = await db
        .from('documents')
        .select('id, company_id, file_path, file_name, original_file_name, mime_type')
        .eq('id', s.documentId)
        .eq('company_id', companyId)
        .maybeSingle()
      if (!d?.file_path) throw new PackError('Nie znaleziono dokumentu w Moich dokumentach.')
      const blob = await getBlob(String(d.file_path), { access: 'private' }).catch(() => null)
      if (!blob || blob.statusCode !== 200 || !blob.stream)
        throw new PackError('Nie udało się otworzyć pliku dokumentu.')
      const name = String(d.original_file_name ?? d.file_name ?? 'plik')
      out.push({
        name,
        mime: ANY_MIME(d.mime_type as string | null, name),
        bytes: new Uint8Array(await new Response(blob.stream).arrayBuffer()),
        documentId: String(d.id),
      })
      continue
    }
    const path = String(s.path ?? '')
    if (
      !path.startsWith(`${companyId}/`) ||
      path.split('/').some(x => x === '..' || x === '.' || x === '') ||
      !stagedPathOwnedBy(path, userId)
    )
      throw new PackError('Nieprawidłowa ścieżka pliku. Dodaj plik jeszcze raz.')
    const { data, error } = await db.storage.from(STAGING_BUCKET).download(path)
    if (error || !data) throw new PackError('Plik wygasł albo nie dotarł. Dodaj go jeszcze raz.')
    const name = String(s.name ?? '') || path.split('/').pop() || 'plik'
    out.push({ name, mime: ANY_MIME(s.type, name), bytes: new Uint8Array(await data.arrayBuffer()) })
  }
  return out
}

/** Rozpakowuje e-maile (winmail.dat, .eml, .msg) – kolejność plików jest zawsze ta sama. */
async function expandPack(files: PackFile[]): Promise<{ emailText: string; files: PackFile[]; skipped: string[] }> {
  const texts: string[] = []
  const flat: PackFile[] = []
  const skipped: string[] = []
  for (const f of files) {
    if (!isContainer(f)) {
      flat.push(f)
      continue
    }
    try {
      const e = await expandEmailFile(
        { bytes: f.bytes, mime: isTnef(f.bytes) ? TNEF_MIME : f.mime, name: f.name },
        ANY_MIME,
      )
      if (e.text.trim()) texts.push(e.text.trim())
      for (const a of e.attachments) flat.push({ name: a.name ?? 'załącznik', mime: a.mime, bytes: a.bytes })
      skipped.push(...e.skipped)
    } catch {
      throw new PackError(`Nie udało się otworzyć „${f.name}”. Zapisz maila ponownie albo dodaj załączniki osobno.`)
    }
  }
  const kept: PackFile[] = []
  for (const f of flat) {
    if (kept.length >= PACK_MAX_FILES) skipped.push(`${f.name} (ponad ${PACK_MAX_FILES} plików)`)
    else if (f.bytes.length > MAX_FILE_BYTES) skipped.push(`${f.name} (ponad 30 MB)`)
    else if (scanFileBytes(f.name, f.bytes)) skipped.push(`${f.name} (zatrzymany ze względów bezpieczeństwa)`)
    else kept.push(f)
  }
  return { emailText: texts.join('\n\n---\n\n').slice(0, 15_000), files: kept, skipped }
}

async function firstPages(bytes: Uint8Array, pages: number): Promise<Uint8Array | null> {
  try {
    const { PDFDocument } = await import('pdf-lib')
    const src = await PDFDocument.load(bytes, { ignoreEncryption: true })
    if (src.getPageCount() <= pages) return bytes
    const out = await PDFDocument.create()
    const copied = await out.copyPages(
      src,
      Array.from({ length: pages }, (_, i) => i),
    )
    copied.forEach(p => out.addPage(p))
    return await out.save()
  } catch {
    return null
  }
}

type Part =
  | { type: 'file'; data: Uint8Array; mediaType: string }
  | { type: 'image'; image: Uint8Array; mediaType: string }
  | { type: 'text'; text: string }

async function projectsOf(companyId: string) {
  const { data } = await createServiceRoleClient()
    .from('projects')
    .select('id, name, kind, site_address, buyer_name, status')
    .eq('company_id', companyId)
    .neq('status', 'settled')
    .order('created_at', { ascending: false })
    .limit(200)
  return (data ?? []) as {
    id: string
    name: string
    kind: string | null
    site_address: string | null
    buyer_name: string | null
  }[]
}

/** Krok 1: rozpakuj i opisz. Niczego nie zapisuje. */
export async function analyzePack(o: {
  companyId: string
  companyName: string
  userId: string
  sources: PackSource[]
  note: string
  /** Mail, z którego są dokumenty (temat, nadawca, treść) – gdy paczka to dokumenty z „Moich dokumentów” */
  emailText?: string | null
}): Promise<PackAnalysis> {
  const pack = await expandPack(await loadSources(o.companyId, o.userId, o.sources))
  if (o.emailText?.trim())
    pack.emailText = [o.emailText.trim().slice(0, 15_000), pack.emailText].filter(Boolean).join('\n\n---\n\n')
  if (!pack.files.length)
    throw new PackError(
      pack.skipped.length
        ? `W paczce nie ma plików do zapisania (pominięte: ${pack.skipped.join(', ')}).`
        : 'W paczce nie ma żadnych plików.',
    )
  const parts: Part[] = []
  const notes: (string | null)[] = []
  let budget = AI_TOTAL_BYTES
  let textBudget = 30_000
  for (const f of pack.files) {
    let note: string | null = null
    if (f.mime === 'application/pdf') {
      const short = await firstPages(f.bytes, AI_PDF_PAGES)
      if (short && short.length <= budget) {
        parts.push({ type: 'file', data: short, mediaType: 'application/pdf' })
        budget -= short.length
      } else note = 'nie dołączono (za duży albo uszkodzony) – oceń po nazwie'
    } else if (/^image\/(jpeg|png|webp)$/.test(f.mime) && f.bytes.length <= Math.min(budget, 5 * 1024 * 1024)) {
      parts.push({ type: 'image', image: f.bytes, mediaType: f.mime })
      budget -= f.bytes.length
    } else {
      const t = (inquiryFileText(f.bytes, f.mime) ?? '').trim().slice(0, Math.min(textBudget, 8000))
      textBudget -= t.length
      note = t ? `treść:\n${t}` : 'treści nie da się odczytać – oceń po nazwie'
    }
    notes.push(note)
  }
  const prompt = packPrompt({
    companyName: o.companyName,
    emailText: pack.emailText,
    files: pack.files.map((f, i) => ({ name: f.name, mime: f.mime, size: f.bytes.length, note: notes[i] })),
    userNote: o.note,
  })
  const subject = /Temat: (.+)/.exec(pack.emailText)?.[1]?.trim()
  const fallbackName = (subject || pack.files[0]?.name.replace(/\.[^.]+$/, '') || 'Nowy projekt').slice(0, 120)
  const files = pack.files.map(f => ({ name: f.name, mime: f.mime, size: f.bytes.length }))
  let raw = null
  for (const model of MODELS) {
    try {
      await assertAiBudget(o.companyId)
      const { text, usage } = await generateText({
        model,
        abortSignal: AbortSignal.timeout(150_000),
        maxOutputTokens: 4000,
        messages: [{ role: 'user', content: [...parts, { type: 'text' as const, text: prompt }] }],
      })
      await recordAiTokens({ companyId: o.companyId, userId: o.userId, source: 'project_pack', model, usage })
      raw = parsePackAi(text)
      if (raw) break
    } catch (e) {
      if (e instanceof AiBudgetExceededError) throw new PackError(e.message)
      console.error('[file-pack]', model, e instanceof Error ? e.message : e)
    }
  }
  const base = toPackAnalysis(
    raw ?? { summary: null, sender: null, project: null, files: [], next_step: null },
    files,
    {
      fallbackName,
      skipped: pack.skipped,
    },
  )
  if (!raw)
    base.summary = 'AI nie odczytało zawartości – opis plików jest tylko z nazw. Możesz mimo to założyć projekt.'
  const all = await projectsOf(o.companyId)
  return {
    ...base,
    matches: matchProjects(all, base.project),
    projects: all.map(p => ({ id: p.id, name: p.name, kind: p.kind })),
  }
}

export type PackMode = 'new' | 'existing' | 'documents'

/** Krok 2: zapis po decyzji użytkownika. Zwraca projekt (gdy jest) i liczbę zapisanych plików. */
export async function applyPack(o: {
  companyId: string
  userId: string
  sources: PackSource[]
  mode: PackMode
  project?: Partial<PackProjectDraft> | null
  projectId?: string | null
  files: Pick<PackFileInfo, 'index' | 'kind' | 'title' | 'description' | 'include'>[]
  sender: string | null
}): Promise<{ projectId: string | null; projectName: string | null; saved: number; duplicates: number }> {
  const db = createServiceRoleClient()
  let projectId: string | null = null
  let projectName: string | null = null
  if (o.mode === 'existing') {
    const { data: p } = await db
      .from('projects')
      .select('id, name')
      .eq('id', String(o.projectId ?? ''))
      .eq('company_id', o.companyId)
      .maybeSingle()
    if (!p) throw new PackError('Nie znaleziono wybranego projektu.')
    projectId = String(p.id)
    projectName = String(p.name)
  }
  const pack = await expandPack(await loadSources(o.companyId, o.userId, o.sources))
  if (o.mode === 'new') {
    const name = String(o.project?.name ?? '').trim()
    if (!name) throw new PackError('Podaj nazwę projektu.')
    const { data: p, error } = await db
      .from('projects')
      .insert({
        company_id: o.companyId,
        ...projectFields({ ...(o.project ?? {}), name, status: 'active' }),
        created_by: o.userId,
      })
      .select('id, name')
      .single()
    if (error || !p) throw new PackError('Nie udało się założyć projektu.')
    projectId = String(p.id)
    projectName = String(p.name)
  }
  const choice = new Map(o.files.map(f => [f.index, f]))
  let saved = 0
  let duplicates = 0
  const now = new Date()
  for (let i = 0; i < pack.files.length; i++) {
    const f = pack.files[i]
    const c = choice.get(i)
    if (c && !c.include) continue
    const description = c ? packDocDescription(c, o.sender) : o.sender ? `Z maila: ${o.sender}` : null
    // Dokument, który już jest w „Moich dokumentach” (z maila) – tylko przypięcie do projektu i opis
    const existingId = f.documentId ?? (await findSameFile(o.companyId, fileSha256(f.bytes)))?.id ?? null
    if (existingId) {
      const { data: cur } = await db.from('documents').select('description').eq('id', existingId).maybeSingle()
      const upd: Record<string, unknown> = {}
      if (projectId) upd.project_id = projectId
      if (description && !String(cur?.description ?? '').includes(description.split('\n')[0]))
        upd.description = [cur?.description, description].filter(Boolean).join('\n\n').slice(0, 5000)
      if (Object.keys(upd).length)
        await db.from('documents').update(upd).eq('id', existingId).eq('company_id', o.companyId)
      duplicates++
      continue
    }
    const path = `documents/${o.companyId}/${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, '0')}/paczka-${Date.now()}-${i}-${safeFileName(f.name, 'plik').slice(-120)}`
    const blob = await putPrivateFile(path, Buffer.from(f.bytes), f.mime)
    const { error } = await insertDocuments(db, {
      company_id: o.companyId,
      file_name: f.name.slice(0, 200),
      original_file_name: f.name.slice(0, 200),
      document_type: 'other',
      description,
      file_path: path,
      file_url: blob.url,
      mime_type: f.mime,
      file_size: f.bytes.length,
      status: 'received',
      source: 'upload',
      uploaded_by: o.userId,
      month: todayInCountry(now).slice(0, 7),
      file_sha256: fileSha256(f.bytes),
      project_id: projectId,
      is_test_data: false,
    })
    if (error) {
      console.error('[file-pack] zapis', error.message)
      continue
    }
    saved++
  }
  // Pliki z czatu w magazynie nie są już potrzebne
  const staged = o.sources.map(s => s.path).filter((p): p is string => !!p)
  if (staged.length)
    await db.storage
      .from(STAGING_BUCKET)
      .remove(staged)
      .catch(() => null)
  return { projectId, projectName, saved, duplicates }
}
