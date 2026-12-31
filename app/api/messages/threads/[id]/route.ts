import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireThreadMember } from '@/lib/messages/access'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { isWaThreadId, whatsAppThreadDetail } from '@/lib/messages/whatsapp-threads'
import { attachmentUrl, userNames } from '@/lib/messages/service'
import { roleLabel } from '@/lib/team'
import { caseRoles, isCaseStaff } from '@/lib/messages/case-core'
import { clientWhatsAppWindowOpen, loadCase, moveTargets } from '@/lib/messages/cases'

export const dynamic = 'force-dynamic'

/** GET /api/messages/threads/{id} – rozmowa z wiadomościami, plikami i podpisami (tylko dla uczestników). */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  // Rozmowa z MiSKa na WhatsApp: firma z parametru, dostęp jak do listy rozmów
  if (isWaThreadId(id)) {
    const g = await requireCompanyAccess(_request.nextUrl.searchParams.get('companyId'), { module: 'whatsapp' })
    if (g.error) return g.error
    const detail = await whatsAppThreadDetail({
      id,
      companyId: _request.nextUrl.searchParams.get('companyId')!,
      userId: g.access.user.id,
      role: g.access.role,
      isSuperAdmin: g.access.isSuperAdmin,
    })
    if (!detail) return apiError(404, 'conversation_not_found')
    return NextResponse.json({ success: true, ...detail }, { headers: { 'Cache-Control': 'no-store' } })
  }
  const g = await requireThreadMember(id)
  if (g.error) return g.error
  const { thread, access } = g
  const me = access.user.id
  const supabase = createServiceRoleClient()

  const staff = isCaseStaff(caseRoles(access), access.isSuperAdmin)
  const [{ data: members }, allMsgs, { data: atts }, { data: sigs }, { data: roles }, caseRow] = await Promise.all([
    supabase.from('message_thread_members').select('user_id').eq('thread_id', id),
    loadMessages(supabase, id),
    supabase.from('message_attachments').select('*').eq('thread_id', id),
    supabase
      .from('message_signatures')
      .select('id, attachment_id, user_id, status, note, signed_file_name, signed_file_path, created_at')
      .eq('thread_id', id),
    supabase.from('company_users').select('user_id, role').eq('company_id', thread.company_id),
    loadCase(id, supabase),
  ])
  // Notatki wewnętrzne (propozycja odpowiedzi MiSKi) widzi tylko księgowa
  const msgs = allMsgs.filter(m => staff || !m.internal)
  const memberIds = (members ?? []).map(m => m.user_id)
  const names = await userNames(
    [
      ...memberIds,
      ...msgs.map(m => m.sender_id ?? ''),
      caseRow?.taken_over_by ?? '',
      caseRow?.assigned_to ?? '',
    ].filter(Boolean),
  )
  const roleOf = (uid: string) => (roles ?? []).filter(r => r.user_id === uid).map(r => roleLabel(r.role))

  const byId = new Map(msgs.map(m => [m.id, m]))
  const messages = msgs.map(m => ({
    id: m.id,
    sender_id: m.sender_id,
    sender: m.sender_id ? (names[m.sender_id]?.name ?? 'Użytkownik') : m.author_kind === 'ai' ? 'MiSKa' : '',
    mine: !!m.sender_id && m.sender_id === me,
    author_kind:
      m.author_kind ??
      (m.sender_id ? (caseRow?.client_user_id && m.sender_id === caseRow.client_user_id ? 'client' : null) : 'system'),
    channel: m.channel ?? null,
    internal: !!m.internal,
    delivery: m.delivery ?? null,
    body: m.body,
    created_at: m.created_at,
    reply_to: quoteOf(
      m.reply_to_id ? byId.get(m.reply_to_id) : undefined,
      names,
      me,
      (atts ?? []) as { message_id: string; file_name: string }[],
    ),
    attachments: (atts ?? [])
      .filter(a => a.message_id === m.id)
      .map(a => {
        const s = (sigs ?? []).filter(x => x.attachment_id === a.id)
        // podpisać mogą wszyscy uczestnicy poza osobą, która wysłała plik
        const signers = memberIds.filter(uid => uid !== a.uploaded_by)
        return {
          id: a.id,
          file_name: a.file_name,
          mime_type: a.mime_type,
          file_size: a.file_size,
          url: attachmentUrl(a.file_path),
          needs_signature: a.needs_signature,
          can_sign: a.needs_signature && a.uploaded_by !== me && !s.some(x => x.user_id === me),
          signatures: s.map(x => ({
            user: names[x.user_id]?.name ?? 'Użytkownik',
            status: x.status,
            note: x.note,
            signed_file_name: x.signed_file_name,
            signed_file_url: attachmentUrl(x.signed_file_path),
            created_at: x.created_at,
          })),
          waiting_for: a.needs_signature
            ? signers.filter(uid => !s.some(x => x.user_id === uid)).map(uid => names[uid]?.name ?? 'Użytkownik')
            : [],
        }
      }),
  }))

  await supabase
    .from('message_thread_members')
    .update({ last_read_at: new Date().toISOString() })
    .eq('thread_id', id)
    .eq('user_id', me)

  // Sprawa: status, kto prowadzi, licznik, okno 24 h WhatsApp (ostatnia wiadomość klienta na WhatsAppie)
  let caseInfo = null
  if (caseRow?.case_status) {
    const waWindowOpen =
      caseRow.case_channel === 'whatsapp' && caseRow.client_user_id
        ? await clientWhatsAppWindowOpen(caseRow.client_user_id)
        : null
    caseInfo = {
      status: caseRow.case_status,
      channel: caseRow.case_channel ?? 'app',
      client: caseRow.client_user_id ? (names[caseRow.client_user_id]?.name ?? null) : null,
      is_client: caseRow.client_user_id === me,
      assigned_to: caseRow.assigned_to ? (names[caseRow.assigned_to]?.name ?? null) : null,
      taken_over_by: caseRow.taken_over_by
        ? { id: caseRow.taken_over_by, name: names[caseRow.taken_over_by]?.name ?? '' }
        : null,
      waiting_since: caseRow.waiting_since,
      first_response_at: caseRow.first_response_at,
      wa_window_open: waWindowOpen,
      can_manage: staff,
      move_targets: staff ? await moveTargets(caseRow, me) : [],
    }
  }

  return NextResponse.json(
    {
      success: true,
      thread: { id: thread.id, subject: thread.subject, company_id: thread.company_id },
      case: caseInfo,
      last_message_id: msgs.length ? msgs[msgs.length - 1].id : null,
      participants: memberIds.map(uid => ({
        id: uid,
        name: names[uid]?.name ?? 'Użytkownik',
        roles: roleOf(uid),
        me: uid === me,
      })),
      messages,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

type MsgRow = {
  id: string
  sender_id: string | null
  body: string
  created_at: string
  reply_to_id?: string | null
  author_kind?: string | null
  channel?: string | null
  internal?: boolean | null
  delivery?: string | null
}

/** Wiadomości rozmowy; przed migracją 215 bez rodzaju autora, przed 037 (brak kolumny reply_to_id) bez cytatów. */
async function loadMessages(supabase: ReturnType<typeof createServiceRoleClient>, threadId: string): Promise<MsgRow[]> {
  const withCase = await supabase
    .from('messages')
    .select('id, sender_id, body, created_at, reply_to_id, author_kind, channel, internal, delivery')
    .eq('thread_id', threadId)
    .order('created_at')
    .limit(1000)
  if (!withCase.error) return (withCase.data ?? []) as MsgRow[]
  const withReply = await supabase
    .from('messages')
    .select('id, sender_id, body, created_at, reply_to_id')
    .eq('thread_id', threadId)
    .order('created_at')
    .limit(1000)
  if (!withReply.error) return (withReply.data ?? []) as MsgRow[]
  const plain = await supabase
    .from('messages')
    .select('id, sender_id, body, created_at')
    .eq('thread_id', threadId)
    .order('created_at')
    .limit(1000)
  return (plain.data ?? []) as MsgRow[]
}

/** Krótki cytat do pokazania nad odpowiedzią (tylko z tej samej rozmowy – mapa zawiera jej wiadomości). */
function quoteOf(
  m: MsgRow | undefined,
  names: Record<string, { name: string }>,
  me: string,
  atts: { message_id: string; file_name: string }[],
) {
  if (!m) return null
  const files = atts.filter(a => a.message_id === m.id).map(a => a.file_name)
  return {
    id: m.id,
    sender: m.sender_id === me ? 'Ty' : m.sender_id ? (names[m.sender_id]?.name ?? 'Użytkownik') : 'MiSKa',
    body: (m.body ?? '').slice(0, 200),
    files,
  }
}
