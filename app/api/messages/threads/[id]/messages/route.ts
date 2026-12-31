import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { jsonError } from '@/lib/auth/company-access'
import { checkFiles, cleanText, requireThreadMember } from '@/lib/messages/access'
import { addMessage, filesFromForm, resolveReplyTo, userNames } from '@/lib/messages/service'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { caseRoles, conflictingSince, isCaseStaff, type AuthorKind } from '@/lib/messages/case-core'
import { loadCase } from '@/lib/messages/cases'
import { CASE_UI } from '@/lib/messages/case-texts'

export const dynamic = 'force-dynamic'

/**
 * POST /api/messages/threads/{id}/messages (multipart): body, files[], needsSignature, lastSeenId, force – odpowiedź w rozmowie.
 * Sprawa klienta (zabezpieczenie przed sprzecznymi odpowiedziami):
 * - gdy rozmowę przejęła inna księgowa → 409 (trzeba ją najpierw przejąć),
 * - gdy od lastSeenId napisał klient, MiSKa albo inna księgowa → 409 { conflict: true } (force=true wysyła mimo to).
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireThreadMember(id, true)
  if (g.error) return g.error
  const fd = await request.formData().catch(() => null)
  if (!fd) return apiError(400, 'invalid_form')

  const body = cleanText(fd.get('body'), 10000)
  const files = filesFromForm(fd)
  const needsSignature = fd.get('needsSignature') === 'true'
  if (!body && !files.length) return jsonError(400, 'Napisz wiadomość albo dołącz plik')
  if (needsSignature && !files.length) return jsonError(400, 'Do podpisu trzeba dołączyć plik')
  const fileErr = checkFiles(files)
  if (fileErr) return jsonError(400, fileErr)
  const replyToId = await resolveReplyTo(id, fd.get('replyToId'))
  if (replyToId === 'invalid') return jsonError(400, 'Cytowana wiadomość nie należy do tej rozmowy')

  const access = g.access
  const me = access.user.id
  const staff = isCaseStaff(caseRoles(access), access.isSuperAdmin)
  const c = await loadCase(id)
  if (c?.case_status && staff && c.client_user_id !== me) {
    if (c.taken_over_by && c.taken_over_by !== me) {
      const names = await userNames([c.taken_over_by])
      return NextResponse.json(
        { success: false, error: CASE_UI.takenOverByOther(names[c.taken_over_by]?.name ?? ''), taken_over: true },
        { status: 409 },
      )
    }
    if (fd.get('force') !== 'true') {
      const { data: rows } = await createServiceRoleClient()
        .from('messages')
        .select('id, created_at, author_kind, sender_id, internal')
        .eq('thread_id', id)
        .order('created_at')
        .limit(1000)
      const lastSeen = typeof fd.get('lastSeenId') === 'string' ? (fd.get('lastSeenId') as string) : null
      const newer = conflictingSince(
        (rows ?? []) as {
          id: string
          created_at: string
          author_kind: AuthorKind | null
          sender_id: string | null
          internal?: boolean
        }[],
        lastSeen,
        me,
      )
      if (newer.length)
        return NextResponse.json(
          { success: false, error: CASE_UI.conflictBody, conflict: true, newer },
          { status: 409 },
        )
    }
  }

  const res = await addMessage({
    companyId: g.thread.company_id,
    threadId: id,
    senderId: g.access.user.id,
    body,
    files,
    needsSignature,
    replyToId,
    // Księgowa w sprawie klienta odpowiada jako księgowa (także gdy ma w firmie drugą rolę, np. Właściciel)
    ...(c?.case_status
      ? { authorKind: (staff && c.client_user_id !== me ? 'accountant' : 'client') as AuthorKind }
      : {}),
  })
  if ('error' in res) return jsonError(500, res.error)
  return NextResponse.json({ success: true, messageId: res.id })
}
