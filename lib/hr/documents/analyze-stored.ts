import { createServiceRoleClient } from '@/lib/supabase/server'
import { readHrDocument } from '@/lib/hr/contracts/ai'
import { notifyImportantDocument } from './notify'
import { proposalOf, sanitizeReading } from './privacy'
import { isExtraKind } from './kinds'

/** Pliki z kartotek osób leżą w prywatnym magazynie załączników, pod hr/<firma>/<osoba>/. */
export const HR_BUCKET = 'invoice-attachments'
const BUCKET = HR_BUCKET

/** Kolumny dokumentu z kartoteki osoby zwracane do ekranu. */
export const DOC_COLUMNS =
  'id, worker_id, name, kind, mime_type, size_bytes, signed, ai_summary, ai_actions, ai_deadline, important, handled_at, created_at, e_signatures, signed_from_id, share_expires_at, title, doc_number, issued_on, valid_until, replaced_by, notes, review_status, reviewed_at, ai_proposal, source'

/** Odczyt AI zapisanego pliku: rodzaj, streszczenie, co zrobić, termin; ważne pisma powiadamiają księgową. */
export async function analyzeStored(
  doc: Record<string, unknown>,
  path: string,
  companyId: string,
  workerId: string,
  typed: Record<string, string | null> = {},
) {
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
  const { data: updated } = await supabase
    .from('attendance_worker_documents')
    .update(patch)
    .eq('id', doc.id as string)
    .select(DOC_COLUMNS)
    .single()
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
