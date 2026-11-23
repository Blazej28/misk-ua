import { NextRequest, NextResponse } from 'next/server'
import { jsonError } from '@/lib/auth/company-access'
import { checkFiles, cleanText, requireThreadMember } from '@/lib/messages/access'
import { addMessage, filesFromForm, resolveReplyTo } from '@/lib/messages/service'

export const dynamic = 'force-dynamic'

/** POST /api/messages/threads/{id}/messages (multipart): body, files[], needsSignature – odpowiedź w rozmowie. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireThreadMember(id)
  if (g.error) return g.error
  const fd = await request.formData().catch(() => null)
  if (!fd) return jsonError(400, 'Nieprawidłowe dane formularza')

  const body = cleanText(fd.get('body'), 10000)
  const files = filesFromForm(fd)
  const needsSignature = fd.get('needsSignature') === 'true'
  if (!body && !files.length) return jsonError(400, 'Napisz wiadomość albo dołącz plik')
  if (needsSignature && !files.length) return jsonError(400, 'Do podpisu trzeba dołączyć plik')
  const fileErr = checkFiles(files)
  if (fileErr) return jsonError(400, fileErr)
  const replyToId = await resolveReplyTo(id, fd.get('replyToId'))
  if (replyToId === 'invalid') return jsonError(400, 'Cytowana wiadomość nie należy do tej rozmowy')

  const res = await addMessage({
    companyId: g.thread.company_id,
    threadId: id,
    senderId: g.access.user.id,
    body,
    files,
    needsSignature,
    replyToId,
  })
  if ('error' in res) return jsonError(500, res.error)
  return NextResponse.json({ success: true, messageId: res.id })
}
