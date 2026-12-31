import { apiError } from '@/lib/http/api-errors'
import { APP_LOCALE } from '@/lib/country'
import { after, NextRequest, NextResponse } from 'next/server'
import { afterMove, moveDocumentToCompany, moveTargetForDocument } from '@/lib/documents/company-move'
import { CM_T } from '@/lib/documents/company-move-texts'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, ownsRecord, requireRowCompanyAccess } from '@/lib/auth/company-access'
import { hiddenHrDocumentIds } from '@/lib/documents/hr-only'
import { roleLabel } from '@/lib/team'
import { NA } from '@/lib/documents/next-actions-texts'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

const COSTABLE = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']

/** GET /api/documents/:id/action – osoby z firmy, do których można „Przekazać do…” dokument. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireRowCompanyAccess('documents', id, { permission: 'documents' })
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const { data: members } = await supabase.from('company_users').select('user_id, role').eq('company_id', g.companyId!)
  const ids = [...new Set((members ?? []).map(m => String(m.user_id)))].filter(x => x !== g.access.user.id)
  const { data: users } = ids.length
    ? await supabase.from('users').select('id, name, email').in('id', ids)
    : { data: [] }
  const people = (users ?? [])
    .map(u => {
      const role = String((members ?? []).find(m => String(m.user_id) === String(u.id))?.role ?? '')
      return { id: String(u.id), name: String(u.name || u.email || 'Osoba'), role: roleLabel(role) }
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'pl'))
  return NextResponse.json({ people })
}

/**
 * POST /api/documents/:id/action – akcje przy dokumencie w „Moich dokumentach”:
 * { action: 'to_cost' } – „Dodaj do kosztów” (PDF / zdjęcie → AI → Faktury → Zakupy, do opisu), zwraca { invoiceId },
 * { action: 'reject' } / { action: 'restore' } – „Odrzuć” (status „Odrzucony”) / „Przywróć”,
 * { action: 'move_company', check? } – „Przenieś do firmy z NIP nabywcy” (inna firma tej osoby z NIP na dokumencie),
 * { action: 'message', userId, ids?, note?, sign? } – „Wyślij współpracownikowi”: rozmowa w Wiadomościach z plikami (opcjonalnie do podpisu),
 * { action: 'forward', userId, note? } – „Przekaż do…”: powiadomienie w dzwonku (i push) tylko dla wybranej osoby z firmy.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireRowCompanyAccess('documents', id, { permission: 'documents', write: true })
  if (g.error) return g.error
  const companyId = g.companyId
  if (!companyId) return apiError(400, 'document_not_in_company')
  const body = (await request.json().catch(() => ({}))) as {
    action?: string
    userId?: string
    note?: string
    check?: boolean
    ids?: unknown[]
    sign?: boolean
  }
  const supabase = createServiceRoleClient()
  const { data: doc } = await supabase
    .from('documents')
    .select(
      'id, file_name, document_type, mime_type, status, ksef_invoice_id, duplicate_of, sales_invoice_id, amount, currency, counterparty',
    )
    .eq('id', id)
    .single()
  if (!doc) return apiError(404, 'not_found')

  // „Przenieś do firmy z NIP nabywcy”: dokument dla innej firmy tej osoby (check: true – tylko nazwa firmy do potwierdzenia)
  if (body.action === 'move_company') {
    const { data: full } = await supabase
      .from('documents')
      .select('company_id, verification_status, verification_note, ai_contractor_nip, document_type')
      .eq('id', id)
      .single()
    if (!full || full.verification_status !== 'to_verify') return jsonError(400, CM_T.noTarget)
    const target = await moveTargetForDocument(g.access.user.id, {
      company_id: String(full.company_id),
      verification_note: (full.verification_note as string | null) ?? null,
      ai_contractor_nip: (full.ai_contractor_nip as string | null) ?? null,
      document_type: String(full.document_type),
    })
    if (!target) return jsonError(404, CM_T.noTarget)
    if (body.check) return NextResponse.json({ target: { id: target.id, name: target.name, nip: target.nip } })
    const r = await moveDocumentToCompany(id, target.id)
    if (!r.ok) return jsonError(409, r.error)
    after(() =>
      afterMove({ documentId: id, companyId: target.id, type: r.type, userId: g.access.user.id, source: 'app' }).catch(
        () => undefined,
      ),
    )
    return NextResponse.json({ ok: true, companyId: target.id, companyName: r.companyName })
  }

  if (body.action === 'reject' || body.action === 'restore') {
    const status = body.action === 'reject' ? 'rejected' : 'received'
    const { error } = await supabase
      .from('documents')
      .update({ status, updated_at: new Date().toISOString() })
      .eq('id', id)
    if (error) return apiError(500, 'save_failed')
    return NextResponse.json({ ok: true, status })
  }

  if (body.action === 'to_cost') {
    if (doc.ksef_invoice_id) return NextResponse.json({ invoiceId: doc.ksef_invoice_id })
    if (doc.duplicate_of) return jsonError(409, 'Ten dokument jest już w aplikacji (dubel).')
    if (doc.sales_invoice_id || doc.document_type === 'sales_invoice')
      return jsonError(400, 'To faktura sprzedaży – jest w Faktury → Sprzedaż.')
    if (!COSTABLE.includes(String(doc.mime_type)))
      return jsonError(400, 'Do kosztów można dodać PDF albo zdjęcie dokumentu.')
    if (doc.document_type !== 'cost_invoice' && doc.document_type !== 'receipt') {
      await supabase.from('documents').update({ document_type: 'cost_invoice' }).eq('id', id)
    }
    const { promotePhotoPurchase } = await import('@/lib/documents/photo-purchase')
    const r = await promotePhotoPurchase(id, { force: true })
    if (r.ok) return NextResponse.json({ invoiceId: r.invoiceId })
    const { data: again } = await supabase.from('documents').select('ksef_invoice_id').eq('id', id).maybeSingle()
    if (again?.ksef_invoice_id) return NextResponse.json({ invoiceId: again.ksef_invoice_id })
    return jsonError(422, r.error)
  }

  // „Wyślij współpracownikowi”: rozmowa w Wiadomościach z plikami (widać ją u nadawcy i odbiorcy),
  // opcjonalnie z prośbą o podpis; dzwonek i push prowadzą do tej rozmowy.
  if (body.action === 'message') {
    const userId = String(body.userId ?? '')
    const { data: member } = await supabase
      .from('company_users')
      .select('user_id')
      .eq('company_id', companyId)
      .eq('user_id', userId)
      .maybeSingle()
    if (!member || userId === g.access.user.id) return jsonError(400, NA.coworkerErrPerson)
    const wanted = [
      ...new Set([id, ...(Array.isArray(body.ids) ? body.ids.filter((x): x is string => typeof x === 'string') : [])]),
    ].slice(0, 10)
    const { data: docs } = await supabase
      .from('documents')
      .select('id, company_id, file_name, original_file_name, file_path, file_url, mime_type, uploaded_by')
      .in('id', wanted)
    // tylko dokumenty tej firmy, które osoba może widzieć (Pracownik – tylko swoje)
    const hidden = await hiddenHrDocumentIds(g.access, companyId)
    const mine = (docs ?? []).filter(
      d => d.company_id === companyId && ownsRecord(g.access, d.uploaded_by) && !hidden.has(String(d.id)),
    )
    const { documentFileBytes } = await import('@/lib/documents/photo-purchase')
    const files: File[] = []
    for (const d of mine) {
      const f = await documentFileBytes(d)
      if (!f) return jsonError(502, NA.coworkerErrFile(String(d.original_file_name || d.file_name || '')))
      const name = String(d.original_file_name || d.file_name || 'dokument').slice(0, 200)
      files.push(
        new File([f.bytes as BlobPart], name, {
          type: (d.mime_type as string | null) || f.mime || 'application/octet-stream',
        }),
      )
    }
    if (!files.length) return jsonError(404, NA.coworkerErrFile(''))
    const { checkFiles } = await import('@/lib/messages/access')
    const fileErr = checkFiles(files)
    if (fileErr) return jsonError(400, fileErr)
    const sign = body.sign === true
    const note = typeof body.note === 'string' ? body.note.trim().slice(0, 2000) : ''
    const subject = (sign ? NA.coworkerSubjectSign : NA.coworkerSubject)(files.map(f => f.name).join(', ')).slice(
      0,
      200,
    )
    const { data: thread, error: tErr } = await supabase
      .from('message_threads')
      .insert({ company_id: companyId, subject, created_by: g.access.user.id })
      .select('id')
      .single()
    if (tErr || !thread) return jsonError(500, NA.coworkerErrSend)
    const { error: mErr } = await supabase
      .from('message_thread_members')
      .insert([g.access.user.id, userId].map(user_id => ({ thread_id: thread.id, user_id })))
    if (mErr) {
      await supabase.from('message_threads').delete().eq('id', thread.id)
      return jsonError(500, NA.coworkerErrSend)
    }
    const { addMessage } = await import('@/lib/messages/service')
    const res = await addMessage({
      companyId,
      threadId: thread.id,
      senderId: g.access.user.id,
      body: note || (sign ? NA.coworkerBodySign : NA.coworkerBody),
      files,
      needsSignature: sign,
    })
    if ('error' in res) {
      await supabase.from('message_threads').delete().eq('id', thread.id)
      return jsonError(500, res.error)
    }
    const { data: me } = await supabase.from('users').select('name, email').eq('id', g.access.user.id).maybeSingle()
    const who = String(me?.name || me?.email || NA.coworkerSomeone)
    const link = `/messages?rozmowa=${thread.id}`
    const title = NA.coworkerNotifTitle(who, subject).slice(0, 200)
    await supabase.from('client_notifications').insert({
      company_id: companyId,
      title,
      body: note || files.map(f => f.name).join(', '),
      type: 'document_received',
      status: 'unread',
      assigned_to: userId,
      metadata: {
        kind: 'document_forwarded',
        document_ids: mine.map(d => d.id),
        thread_id: thread.id,
        from_user: g.access.user.id,
        link,
      },
    })
    const { sendPushToUser } = await import('@/lib/push/send')
    await sendPushToUser(userId, {
      title,
      body: note || files.map(f => f.name).join(', '),
      url: link,
      companyId,
      tag: `doc-message-${thread.id}`,
    }).catch(() => 0)
    return NextResponse.json({ ok: true, threadId: thread.id })
  }

  if (body.action === 'forward') {
    const userId = String(body.userId ?? '')
    const { data: member } = await supabase
      .from('company_users')
      .select('user_id')
      .eq('company_id', companyId)
      .eq('user_id', userId)
      .maybeSingle()
    if (!member) return jsonError(400, 'Ta osoba nie należy do firmy.')
    const { data: me } = await supabase.from('users').select('name, email').eq('id', g.access.user.id).maybeSingle()
    const who = String(me?.name || me?.email || 'Ktoś z firmy')
    const note = typeof body.note === 'string' ? body.note.trim().slice(0, 1000) : ''
    const amount =
      doc.amount !== null && doc.amount !== undefined
        ? ` · ${Number(doc.amount).toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${doc.currency && doc.currency !== 'UAH' ? doc.currency : 'грн'}`
        : ''
    const title = `${who} przekazuje Ci dokument: ${doc.counterparty || doc.file_name}`.slice(0, 200)
    const link = `/client/documents?doc=${id}`
    const notifBody = [
      `${doc.file_name}${amount}`,
      note ? `„${note}”` : null,
      'Otwórz, sprawdź i zdecyduj: dodaj do kosztów, odrzuć albo przekaż dalej.',
    ]
      .filter(Boolean)
      .join('\n')
    const { error } = await supabase.from('client_notifications').insert({
      company_id: companyId,
      title,
      body: notifBody,
      type: 'document_received',
      status: 'unread',
      assigned_to: userId,
      metadata: { kind: 'document_forwarded', document_id: id, from_user: g.access.user.id, link },
    })
    if (error) return jsonError(500, 'Nie udało się przekazać dokumentu.')
    const { sendPushToUser } = await import('@/lib/push/send')
    await sendPushToUser(userId, {
      title,
      body: note || doc.file_name,
      url: link,
      companyId,
      tag: `doc-forward-${id}`,
    }).catch(() => 0)
    return NextResponse.json({ ok: true })
  }

  return jsonError(400, 'Nieznana akcja.')
}
