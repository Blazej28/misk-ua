import type { SupabaseClient } from '@supabase/supabase-js'
import { randomUUID } from 'crypto'
import { generateText } from '@/lib/ai/private'
import { recordAiTokens } from '@/lib/billing/usage'
import { putPrivateFile } from '@/lib/storage/private-blob'
import {
  MAX_POSTING_FILES,
  POSTING_FILE_TYPES,
  postingFiles,
  safeFileName,
  sanitizeProposal,
  type PostingFile,
  type PostingFileKind,
  type PostingProposal,
} from './self-core'
import { FILES, READ_PROMPT } from './posting-texts'

/**
 * Pliki przy delegowaniu (skan A1, potwierdzenie zgłoszenia) w prywatnym magazynie
 * documents/<firma>/delegowanie/<delegowanie>/<losowa nazwa> i odczyt danych przez AI (propozycja do zatwierdzenia).
 */
export const MAX_POSTING_FILE_BYTES = 15 * 1024 * 1024

const MODELS = [
  process.env.HR_CONTRACT_AI_MODEL,
  process.env.DOCUMENT_AI_MODEL,
  'anthropic/claude-haiku-5.5',
  'anthropic/claude-sonnet-5.5',
].filter((m, i, a): m is string => !!m && a.indexOf(m) === i)

/** Odczyt numeru i dat ze skanu A1 / potwierdzenia zgłoszenia. Nigdy nie rzuca: przy błędzie null. */
export async function readPostingDoc(opts: {
  bytes: Uint8Array
  mime: string
  company: string
  companyId: string
  filePath: string | null
}): Promise<PostingProposal | null> {
  if (!POSTING_FILE_TYPES.includes(opts.mime)) return null
  const isPdf = opts.mime === 'application/pdf'
  for (const model of MODELS) {
    try {
      const { text, usage } = await generateText({
        model,
        abortSignal: AbortSignal.timeout(45_000),
        maxOutputTokens: 400,
        messages: [
          {
            role: 'user',
            content: [
              isPdf
                ? { type: 'file', data: opts.bytes, mediaType: 'application/pdf' }
                : { type: 'image', image: opts.bytes, mediaType: opts.mime },
              { type: 'text', text: READ_PROMPT(opts.company) },
            ],
          },
        ],
      })
      await recordAiTokens({ companyId: opts.companyId, source: 'hr-postings', model: String(model), usage })
      const m = text.match(/\{[\s\S]*\}/)
      if (!m) continue
      return sanitizeProposal(JSON.parse(m[0]), opts.filePath, new Date().toISOString())
    } catch (e) {
      console.error('[hr-postings/read]', model, e instanceof Error ? e.message : e)
    }
  }
  return null
}

export type AddFileResult =
  | { ok: true; file: PostingFile; files: PostingFile[]; proposal: PostingProposal | null }
  | { ok: false; error: string; status: number }

/**
 * Zapisuje plik przy delegowaniu. `read` – od razu odczyt AI (ekran czeka na wynik);
 * z WhatsAppa odczyt idzie w tle przez `readAndPropose`.
 */
export async function addPostingFile(
  supabase: SupabaseClient,
  o: {
    companyId: string
    postingId: string
    kind: PostingFileKind
    bytes: Uint8Array
    mime: string
    name: string
    userId: string | null
    read: boolean
  },
): Promise<AddFileResult> {
  if (!POSTING_FILE_TYPES.includes(o.mime)) return { ok: false, error: FILES.errors.type, status: 400 }
  if (o.bytes.byteLength > MAX_POSTING_FILE_BYTES) return { ok: false, error: FILES.errors.size, status: 400 }
  const { data: row, error } = await supabase
    .from('hr_postings')
    .select('id, files')
    .eq('id', o.postingId)
    .eq('company_id', o.companyId)
    .maybeSingle()
  if (error || !row) return { ok: false, error: FILES.errors.notFound, status: 404 }
  const files = postingFiles(row.files)
  if (files.length >= MAX_POSTING_FILES) return { ok: false, error: FILES.errors.tooMany, status: 400 }
  const name = safeFileName(o.name, o.mime)
  const path = `documents/${o.companyId}/delegowanie/${o.postingId}/${randomUUID()}-${name}`
  const blob = await putPrivateFile(path, Buffer.from(o.bytes), o.mime)
  const file: PostingFile = {
    path: blob.pathname,
    url: blob.url,
    name: o.name.slice(0, 120) || name,
    mime: o.mime,
    size: o.bytes.byteLength,
    kind: o.kind,
    uploaded_at: new Date().toISOString(),
    uploaded_by: o.userId,
  }
  const next = [...files, file]
  const { error: e2 } = await supabase
    .from('hr_postings')
    .update({ files: next, updated_at: new Date().toISOString() })
    .eq('id', o.postingId)
    .eq('company_id', o.companyId)
  if (e2) return { ok: false, error: e2.message, status: 500 }
  const proposal =
    o.read && o.kind !== 'other' ? await readAndPropose(supabase, o.companyId, o.postingId, file, o.bytes) : null
  return { ok: true, file, files: next, proposal }
}

/** Odczyt AI i zapis propozycji przy delegowaniu (zastępuje poprzednią). */
export async function readAndPropose(
  supabase: SupabaseClient,
  companyId: string,
  postingId: string,
  file: PostingFile,
  bytes: Uint8Array,
): Promise<PostingProposal | null> {
  const { data: company } = await supabase.from('companies').select('name').eq('id', companyId).maybeSingle()
  const proposal = await readPostingDoc({
    bytes,
    mime: file.mime,
    company: (company?.name as string) || 'firma',
    companyId,
    filePath: file.path,
  })
  if (!proposal) return null
  // plik dodany jako „potwierdzenie zgłoszenia” traktujemy jako zgłoszenie, nawet gdy model nie był pewny rodzaju
  const p =
    file.kind === 'declaration' && proposal.doc === 'other' ? { ...proposal, doc: 'declaration' as const } : proposal
  const fixed = file.kind === 'a1' && p.doc === 'other' ? { ...p, doc: 'a1' as const } : p
  await supabase.from('hr_postings').update({ ai_proposal: fixed }).eq('id', postingId).eq('company_id', companyId)
  return fixed
}

/** Usuwa plik z listy delegowania (sam plik w magazynie zostaje – jak w innych kartotekach). */
export async function removePostingFile(
  supabase: SupabaseClient,
  companyId: string,
  postingId: string,
  path: string,
): Promise<{ ok: boolean; files?: PostingFile[] }> {
  const { data: row } = await supabase
    .from('hr_postings')
    .select('files, ai_proposal')
    .eq('id', postingId)
    .eq('company_id', companyId)
    .maybeSingle()
  if (!row) return { ok: false }
  const files = postingFiles(row.files)
  const next = files.filter(f => f.path !== path)
  if (next.length === files.length) return { ok: false }
  const proposal = row.ai_proposal as PostingProposal | null
  await supabase
    .from('hr_postings')
    .update({
      files: next,
      ...(proposal?.file_path === path ? { ai_proposal: null } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq('id', postingId)
    .eq('company_id', companyId)
  return { ok: true, files: next }
}
