import { after, NextRequest, NextResponse } from 'next/server'
import { afterMove, moveDocumentToCompany, moveTargetForDocument } from '@/lib/documents/company-move'
import { CM_T } from '@/lib/documents/company-move-texts'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireRowCompanyAccess } from '@/lib/auth/company-access'
import { roleLabel } from '@/lib/team'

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
  const { data: users } = ids.length ? await supabase.from('users').select('id, name, email').in('id', ids) : { data: [] }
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
 * { action: 'move_company', check? } – „Przenieś do firmy z NIP nabywcy” (inna firma tej osoby z identyfikatorem na dokumencie),
 * { action: 'forward', userId, note? } – „Przekaż do…”: powiadomienie w dzwonku (i push) tylko dla wybranej osoby z firmy.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireRowCompanyAccess('documents', id, { permission: 'documents' })
  if (g.error) return g.error
  const companyId = g.companyId
  if (!companyId) return jsonError(400, 'Dokument nie jest przypisany do firmy')
  const body = (await request.json().catch(() => ({}))) as { action?: string; userId?: string; note?: string; check?: boolean }
  const supabase = createServiceRoleClient()
  const { data: doc } = await supabase
    .from('documents')
    .select('id, file_name, document_type, mime_type, status, ksef_invoice_id, duplicate_of, sales_invoice_id, amount, currency, counterparty')
    .eq('id', id)
    .single()
  if (!doc) return jsonError(404, 'Nie znaleziono')

  // „Przenieś do firmy z NIP nabywcy”: dokument dla innej firmy tej osoby (check: true – tylko nazwa firmy do potwierdzenia)
  if (body.action === 'move_company') {
    const { data: full } = await supabase.from('documents').select('company_id, verification_status, verification_note, ai_contractor_nip, document_type').eq('id', id).single()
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
    after(() => afterMove({ documentId: id, companyId: target.id, type: r.type, userId: g.access.user.id, source: 'app' }).catch(() => undefined))
    return NextResponse.json({ ok: true, companyId: target.id, companyName: r.companyName })
  }

  if (body.action === 'reject' || body.action === 'restore') {
    const status = body.action === 'reject' ? 'rejected' : 'received'
    const { error } = await supabase.from('documents').update({ status, updated_at: new Date().toISOString() }).eq('id', id)
    if (error) return jsonError(500, 'Nie udało się zapisać')
    return NextResponse.json({ ok: true, status })
  }

  if (body.action === 'to_cost') {
    if (doc.ksef_invoice_id) return NextResponse.json({ invoiceId: doc.ksef_invoice_id })
    if (doc.duplicate_of) return jsonError(409, 'Ten dokument jest już w aplikacji (dubel).')
    if (doc.sales_invoice_id || doc.document_type === 'sales_invoice') return jsonError(400, 'To faktura sprzedaży – jest w Faktury → Sprzedaż.')
    if (!COSTABLE.includes(String(doc.mime_type))) return jsonError(400, 'Do kosztów można dodać PDF albo zdjęcie dokumentu.')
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

  if (body.action === 'forward') {
    const userId = String(body.userId ?? '')
    const { data: member } = await supabase.from('company_users').select('user_id').eq('company_id', companyId).eq('user_id', userId).maybeSingle()
    if (!member) return jsonError(400, 'Ta osoba nie należy do firmy.')
    const { data: me } = await supabase.from('users').select('name, email').eq('id', g.access.user.id).maybeSingle()
    const who = String(me?.name || me?.email || 'Ktoś z firmy')
    const note = typeof body.note === 'string' ? body.note.trim().slice(0, 1000) : ''
    const amount =
      doc.amount !== null && doc.amount !== undefined
        ? ` · ${Number(doc.amount).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${doc.currency && doc.currency !== 'UAH' ? doc.currency : 'zł'}`
        : ''
    const title = `${who} przekazuje Ci dokument: ${doc.counterparty || doc.file_name}`.slice(0, 200)
    const link = `/client/documents?doc=${id}`
    const notifBody = [`${doc.file_name}${amount}`, note ? `„${note}”` : null, 'Otwórz, sprawdź i zdecyduj: dodaj do kosztów, odrzuć albo przekaż dalej.'].filter(Boolean).join('\n')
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
    await sendPushToUser(userId, { title, body: note || doc.file_name, url: link, companyId, tag: `doc-forward-${id}` }).catch(() => 0)
    return NextResponse.json({ ok: true })
  }

  return jsonError(400, 'Nieznana akcja.')
}
