import { NextRequest, NextResponse } from 'next/server'
import { companiesWithModuleDisabled } from '@/lib/modules/server'
import { listWhatsAppThreads } from '@/lib/messages/whatsapp-threads'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireCompanyAccess } from '@/lib/auth/company-access'
import { checkFiles, cleanText, companyMemberIds } from '@/lib/messages/access'
import { addMessage, filesFromForm, userNames } from '@/lib/messages/service'

export const dynamic = 'force-dynamic'

async function whatsAppThreadsFor(companyId: string, access: { user: { id: string }; role: string | null; isSuperAdmin: boolean }) {
  try {
    if ((await companiesWithModuleDisabled([companyId], 'whatsapp')).has(companyId)) return []
    return await listWhatsAppThreads({ companyId, userId: access.user.id, role: access.role, isSuperAdmin: access.isSuperAdmin })
  } catch (e) {
    console.error('[messages/threads] WhatsApp:', (e as Error).message)
    return []
  }
}

/** GET /api/messages/threads?companyId= – moje rozmowy w firmie (tylko te, w których uczestniczę), plus moje rozmowy z MiSKA na WhatsApp. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('companyId')
  const g = await requireCompanyAccess(companyId)
  if (g.error) return g.error
  const me = g.access.user.id
  const supabase = createServiceRoleClient()

  const { data: mine, error } = await supabase
    .from('message_thread_members')
    .select('thread_id, last_read_at, message_threads!inner(id, company_id, subject, created_by, last_message_at)')
    .eq('user_id', me)
    .eq('message_threads.company_id', companyId!)
  if (error) return missingTables(error) ?? jsonError(500, 'Nie udało się pobrać rozmów')

  type Row = { thread_id: string; last_read_at: string | null; message_threads: { id: string; subject: string; created_by: string | null; last_message_at: string } }
  const rows = (mine ?? []) as unknown as Row[]
  const ids = rows.map(r => r.thread_id)
  // Rozmowy z MiSKA na WhatsApp (tylko do odczytu) – na tej samej liście co wiadomości w aplikacji
  const waThreads = await whatsAppThreadsFor(companyId!, g.access)
  if (!ids.length) return NextResponse.json({ success: true, threads: waThreads }, { headers: { 'Cache-Control': 'no-store' } })

  const [{ data: members }, { data: lastMsgs }, { data: pendingAtt }, { data: mySigs }] = await Promise.all([
    supabase.from('message_thread_members').select('thread_id, user_id').in('thread_id', ids),
    supabase.from('messages').select('thread_id, sender_id, body, created_at').in('thread_id', ids).order('created_at', { ascending: false }).limit(500),
    supabase.from('message_attachments').select('id, thread_id, uploaded_by').in('thread_id', ids).eq('needs_signature', true),
    supabase.from('message_signatures').select('attachment_id').in('thread_id', ids).eq('user_id', me),
  ])

  const names = await userNames((members ?? []).map(m => m.user_id))
  const signed = new Set((mySigs ?? []).map(s => s.attachment_id))
  const threads = rows
    .map(r => {
      const t = r.message_threads
      const msgs = (lastMsgs ?? []).filter(m => m.thread_id === t.id)
      const last = msgs[0]
      const unread = msgs.filter(m => m.sender_id !== me && (!r.last_read_at || m.created_at > r.last_read_at)).length
      const toSign = (pendingAtt ?? []).filter(a => a.thread_id === t.id && a.uploaded_by !== me && !signed.has(a.id)).length
      return {
        id: t.id,
        subject: t.subject,
        last_message_at: t.last_message_at,
        last_message: last ? { body: (last.body ?? '').slice(0, 140), sender: names[last.sender_id]?.name ?? '' } : null,
        participants: (members ?? []).filter(m => m.thread_id === t.id && m.user_id !== me).map(m => names[m.user_id]?.name ?? 'Użytkownik'),
        unread,
        to_sign: toSign,
      }
    })
  const all = [...threads, ...waThreads].sort((a, b) => b.last_message_at.localeCompare(a.last_message_at))
  return NextResponse.json({ success: true, threads: all }, { headers: { 'Cache-Control': 'no-store' } })
}

/**
 * POST /api/messages/threads (multipart): companyId, subject, recipients (JSON z id), body, files[], needsSignature
 * Nowa rozmowa. Odbiorcy muszą należeć do tej samej firmy (sprawdzane w bazie).
 */
export async function POST(request: NextRequest) {
  const fd = await request.formData().catch(() => null)
  if (!fd) return jsonError(400, 'Nieprawidłowe dane formularza')
  const companyId = (fd.get('companyId') as string | null) ?? null
  const g = await requireCompanyAccess(companyId)
  if (g.error) return g.error
  const me = g.access.user.id

  const subject = cleanText(fd.get('subject'), 200)
  const body = cleanText(fd.get('body'), 10000)
  const files = filesFromForm(fd)
  const needsSignature = fd.get('needsSignature') === 'true'
  let recipients: string[] = []
  try {
    const parsed = JSON.parse(String(fd.get('recipients') ?? '[]'))
    recipients = Array.isArray(parsed) ? [...new Set(parsed.filter((x): x is string => typeof x === 'string'))] : []
  } catch {
    return jsonError(400, 'Nieprawidłowa lista odbiorców')
  }
  recipients = recipients.filter(id => id !== me)

  if (!subject) return jsonError(400, 'Wpisz temat')
  if (!body && !files.length) return jsonError(400, 'Napisz wiadomość albo dołącz plik')
  if (!recipients.length) return jsonError(400, 'Wybierz co najmniej jednego odbiorcę')
  if (recipients.length > 50) return jsonError(400, 'Za dużo odbiorców')
  if (needsSignature && !files.length) return jsonError(400, 'Do podpisu trzeba dołączyć plik')
  const fileErr = checkFiles(files)
  if (fileErr) return jsonError(400, fileErr)

  const members = await companyMemberIds(companyId!)
  if (recipients.some(id => !members.has(id))) return jsonError(403, 'Można pisać tylko do osób z tej firmy')

  const supabase = createServiceRoleClient()
  const { data: thread, error } = await supabase
    .from('message_threads')
    .insert({ company_id: companyId, subject, created_by: me })
    .select('id')
    .single()
  if (error || !thread) return missingTables(error) ?? jsonError(500, 'Nie udało się utworzyć rozmowy')

  const { error: memErr } = await supabase
    .from('message_thread_members')
    .insert([me, ...recipients].map(user_id => ({ thread_id: thread.id, user_id })))
  if (memErr) {
    await supabase.from('message_threads').delete().eq('id', thread.id)
    return jsonError(500, 'Nie udało się dodać uczestników')
  }

  const res = await addMessage({ companyId: companyId!, threadId: thread.id, senderId: me, body, files, needsSignature })
  if ('error' in res) {
    await supabase.from('message_threads').delete().eq('id', thread.id)
    return jsonError(500, res.error)
  }
  return NextResponse.json({ success: true, threadId: thread.id })
}

/** Czytelny komunikat, gdy migracja 021 nie została jeszcze uruchomiona. */
function missingTables(error: { code?: string; message?: string } | null) {
  if (error && (error.code === 'PGRST205' || error.code === '42P01')) {
    return jsonError(503, 'Moduł Wiadomości nie jest jeszcze włączony w bazie (migracja 021)')
  }
  return null
}
