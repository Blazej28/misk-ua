import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireThreadMember } from '@/lib/messages/access'
import { attachmentUrl, userNames } from '@/lib/messages/service'
import { roleLabel } from '@/lib/team'

export const dynamic = 'force-dynamic'

/** GET /api/messages/threads/{id} – rozmowa z wiadomościami, plikami i podpisami (tylko dla uczestników). */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireThreadMember(id)
  if (g.error) return g.error
  const { thread, access } = g
  const me = access.user.id
  const supabase = createServiceRoleClient()

  const [{ data: members }, { data: msgs }, { data: atts }, { data: sigs }, { data: roles }] = await Promise.all([
    supabase.from('message_thread_members').select('user_id').eq('thread_id', id),
    supabase.from('messages').select('id, sender_id, body, created_at').eq('thread_id', id).order('created_at').limit(1000),
    supabase.from('message_attachments').select('*').eq('thread_id', id),
    supabase.from('message_signatures').select('id, attachment_id, user_id, status, note, signed_file_name, signed_file_path, created_at').eq('thread_id', id),
    supabase.from('company_users').select('user_id, role').eq('company_id', thread.company_id),
  ])
  const memberIds = (members ?? []).map(m => m.user_id)
  const names = await userNames([...memberIds, ...(msgs ?? []).map(m => m.sender_id)])
  const roleOf = (uid: string) => (roles ?? []).filter(r => r.user_id === uid).map(r => roleLabel(r.role))

  const messages = (msgs ?? []).map(m => ({
    id: m.id,
    sender_id: m.sender_id,
    sender: names[m.sender_id]?.name ?? 'Użytkownik',
    mine: m.sender_id === me,
    body: m.body,
    created_at: m.created_at,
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

  return NextResponse.json(
    {
      success: true,
      thread: { id: thread.id, subject: thread.subject, company_id: thread.company_id },
      participants: memberIds.map(uid => ({ id: uid, name: names[uid]?.name ?? 'Użytkownik', roles: roleOf(uid), me: uid === me })),
      messages,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
