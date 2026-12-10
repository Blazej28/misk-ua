import { createServiceRoleClient } from '@/lib/supabase/server'
import { strongestMembership } from '@/lib/auth/company-access'
import { effectivePermissions } from '@/lib/team'
import { withCompany } from '@/lib/company-link'
import { APP_URL } from '@/lib/si-msk/scope'
import { buyerNipFromNote, idDigits, otherOwnCompanyForDocument, type CompanyMatch, type OwnCompany, type PartyNips } from './company-nip-core'
import { CM_T } from './company-move-texts'

/**
 * Dokument dla innej firmy tej samej osoby (NIP na dokumencie ≠ NIP aktywnej firmy, = NIP innej firmy osoby).
 * Pytanie czeka w whatsapp_pending_invoices (kind 'company_move', invoice_id = id dokumentu, company_id = firma docelowa),
 * odpowiedź TAK / NIE przychodzi z WhatsAppa albo z czatu MiSKI w aplikacji.
 */
export const COMPANY_MOVE_KIND = 'company_move'
const PENDING_HOURS = 24
const PURCHASE_TYPES = ['cost_invoice', 'receipt']

/** Firmy osoby, w których może dodawać dokumenty. */
export async function ownDocumentCompanies(userId: string): Promise<OwnCompany[]> {
  const supabase = createServiceRoleClient()
  const { data: rows } = await supabase.from('company_users').select('company_id, role, permissions').eq('user_id', userId)
  const ids = [...new Set((rows ?? []).map(r => String(r.company_id)))]
  if (!ids.length) return []
  const { data: companies } = await supabase.from('companies').select('id, name, nip, regon').in('id', ids).is('deleted_at', null)
  return (companies ?? [])
    .filter(c => {
      const cu = strongestMembership((rows ?? []).filter(r => r.company_id === c.id) as { role: string; permissions: string[] | null }[])
      return !!cu && effectivePermissions(cu.role, cu.permissions).includes('documents')
    })
    .map(c => ({ id: String(c.id), name: String(c.name ?? ''), nip: (c.nip as string | null) ?? null, regon: (c.regon as string | null) ?? null }))
}

/** Inna firma osoby, której NIP jest na dokumencie (null, gdy dokument pasuje do aktywnej firmy albo do żadnej). */
export async function findOtherOwnCompany(userId: string, nips: PartyNips | null | undefined, current: { id: string; nip: string | null; regon?: string | null }): Promise<CompanyMatch | null> {
  if (!nips || ![nips.buyer, nips.seller, nips.other].some(n => idDigits(n).length >= 8 && idDigits(n).length <= 10)) return null
  return otherOwnCompanyForDocument(nips, current, await ownDocumentCompanies(userId))
}

/** Pytanie „zapisać tam?” – czeka na TAK / NIE tej osoby (najnowsze pytanie wygrywa). */
export async function askCompanyMove(o: { userId: string; phone: string | null; documentId: string; targetCompanyId: string }) {
  const { error } = await createServiceRoleClient()
    .from('whatsapp_pending_invoices')
    .insert({ company_id: o.targetCompanyId, invoice_id: o.documentId, user_id: o.userId, phone: o.phone || 'app', kind: COMPANY_MOVE_KIND })
  if (error) console.error('[documents/company-move] pytanie:', error.message)
  return !error
}

type PendingMove = { id: string; company_id: string; invoice_id: string; created_at: string }

/**
 * Pytania czekające na odpowiedź tej osoby: najnowsze i (paczka zdjęć) wcześniejsze z tej samej godziny.
 * Odpowiedź dotyczy tylko NAJNOWSZEGO pytania – gdy później był np. szkic faktury, TAK należy do niego.
 */
export async function pendingCompanyMoves(userId: string): Promise<PendingMove[]> {
  const supabase = createServiceRoleClient()
  const since = new Date(Date.now() - PENDING_HOURS * 3_600_000).toISOString()
  const { data: last } = await supabase
    .from('whatsapp_pending_invoices')
    .select('id, company_id, invoice_id, kind, created_at')
    .eq('user_id', userId)
    .eq('status', 'pending')
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (!last || last.kind !== COMPANY_MOVE_KIND) return []
  const from = new Date(new Date(String(last.created_at)).getTime() - 60 * 60_000).toISOString()
  const { data } = await supabase
    .from('whatsapp_pending_invoices')
    .select('id, company_id, invoice_id, created_at')
    .eq('user_id', userId)
    .eq('status', 'pending')
    .eq('kind', COMPANY_MOVE_KIND)
    .gte('created_at', from)
    .order('created_at', { ascending: true })
  return (data ?? []).map(r => ({ id: String(r.id), company_id: String(r.company_id), invoice_id: String(r.invoice_id), created_at: String(r.created_at) }))
}

/**
 * Przenosi dokument do innej firmy osoby. Plik zostaje w magazynie (dostęp do pliku liczy się z firmy dokumentu w bazie),
 * zdjęty jest projekt starej firmy i wynik odczytu zakupu – zakup powstaje od nowa w firmie docelowej.
 */
export async function moveDocumentToCompany(documentId: string, targetCompanyId: string): Promise<{ ok: true; companyName: string; type: string } | { ok: false; error: string }> {
  const supabase = createServiceRoleClient()
  const { data: doc } = await supabase
    .from('documents')
    .select('id, company_id, document_type, ksef_invoice_id, sales_invoice_id, related_invoice_id')
    .eq('id', documentId)
    .maybeSingle()
  if (!doc) return { ok: false, error: CM_T.gone }
  const { data: target } = await supabase.from('companies').select('id, name').eq('id', targetCompanyId).maybeSingle()
  if (!target) return { ok: false, error: CM_T.gone }
  if (doc.company_id === targetCompanyId) return { ok: true, companyName: String(target.name), type: String(doc.document_type) }
  // Już zaksięgowany w starej firmie (faktura w Zakupach / Sprzedaży): nie przenosimy samego pliku, bo faktura zostałaby osierocona
  if (doc.ksef_invoice_id || doc.sales_invoice_id || doc.related_invoice_id) return { ok: false, error: CM_T.booked }
  const { error } = await supabase
    .from('documents')
    .update({
      company_id: targetCompanyId,
      project_id: null,
      verification_status: 'ok',
      verification_note: CM_T.movedNote,
      purchase_ai_at: null,
      purchase_ai_error: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', documentId)
    .eq('company_id', doc.company_id)
  if (error) return { ok: false, error: CM_T.moveFailed }
  return { ok: true, companyName: String(target.name), type: String(doc.document_type) }
}

/** Po przeniesieniu: faktura kosztowa / paragon → Zakupy firmy docelowej, powiadomienie jej księgowej. */
export async function afterMove(o: { documentId: string; companyId: string; type: string; userId: string; source: 'whatsapp' | 'email' | 'app' }) {
  const { notifyAccountantsNewDocuments } = await import('./flow-server')
  await notifyAccountantsNewDocuments({ companyId: o.companyId, actorId: o.userId, source: o.source === 'app' ? 'upload' : o.source }).catch(() => undefined)
  if (PURCHASE_TYPES.includes(o.type)) {
    const { promotePhotoPurchase } = await import('./photo-purchase')
    await promotePhotoPurchase(o.documentId, { force: true }).catch(e => console.error('[documents/company-move] zakup:', (e as Error).message))
  }
}

const docLink = (id: string, companyId: string) => withCompany(`${APP_URL}/client/documents?doc=${id}`, companyId)

/** Odpowiedź TAK / NIE na pytanie o firmę. Null, gdy nie ma pytania czekającego na odpowiedź. */
export async function resolveCompanyMove(o: { userId: string; answer: 'yes' | 'no'; source: 'whatsapp' | 'app' }): Promise<{ reply: string; background?: () => Promise<string | null> } | null> {
  const pending = await pendingCompanyMoves(o.userId)
  if (!pending.length) return null
  const supabase = createServiceRoleClient()
  // Zajmujemy pytania od razu – podwójne „TAK” nie przeniesie dwa razy
  const { data: claimed } = await supabase
    .from('whatsapp_pending_invoices')
    .update({ status: o.answer === 'yes' ? 'issued' : 'cancelled', decided_at: new Date().toISOString(), result: o.answer === 'yes' ? 'przeniesiono' : 'zostaje w aktywnej firmie' })
    .in('id', pending.map(p => p.id))
    .eq('status', 'pending')
    .select('id')
  const mine = pending.filter(p => (claimed ?? []).some(c => String(c.id) === p.id))
  if (!mine.length) return { reply: CM_T.gone }
  const allowed = new Set((await ownDocumentCompanies(o.userId)).map(c => c.id))
  const lines: string[] = []
  const after: (() => Promise<void>)[] = []
  for (const p of mine) {
    const { data: doc } = await supabase.from('documents').select('id, company_id, document_type').eq('id', p.invoice_id).maybeSingle()
    if (!doc) {
      lines.push(CM_T.gone)
      continue
    }
    const type = String(doc.document_type)
    if (o.answer === 'no') {
      const { data: cur } = await supabase.from('companies').select('name').eq('id', doc.company_id).maybeSingle()
      lines.push(`${CM_T.kept(String(cur?.name ?? ''))}\n${CM_T.link} ${docLink(doc.id, doc.company_id)}`)
      // Osoba potwierdziła, że to wydatek tej firmy – zakup mimo innego NIP nabywcy
      if (PURCHASE_TYPES.includes(type)) {
        after.push(async () => {
          const { promotePhotoPurchase } = await import('./photo-purchase')
          await promotePhotoPurchase(doc.id, { force: true, acceptNotPurchase: true }).catch(() => undefined)
        })
      }
      continue
    }
    if (!allowed.has(p.company_id)) {
      const { data: t } = await supabase.from('companies').select('name').eq('id', p.company_id).maybeSingle()
      lines.push(CM_T.noAccess(String(t?.name ?? '')))
      continue
    }
    const r = await moveDocumentToCompany(doc.id, p.company_id)
    if (!r.ok) {
      lines.push(`❌ ${r.error}`)
      continue
    }
    lines.push(`${CM_T.moved(r.companyName)}${PURCHASE_TYPES.includes(r.type) ? ` ${CM_T.movedPurchase}` : ''}\n${CM_T.link} ${docLink(doc.id, p.company_id)}`)
    after.push(() => afterMove({ documentId: doc.id, companyId: p.company_id, type: r.type, userId: o.userId, source: o.source }))
  }
  return {
    reply: lines.join('\n\n'),
    background: after.length
      ? async () => {
          for (const f of after) await f().catch(() => undefined)
          return null
        }
      : undefined,
  }
}

/** Moje dokumenty → ⋯ → „Przenieś do firmy X”: firma osoby z NIP nabywcy / kontrahenta zapisanym przy dokumencie. */
export async function moveTargetForDocument(userId: string, doc: { company_id: string; verification_note: string | null; ai_contractor_nip: string | null; document_type: string }) {
  const { data: company } = await createServiceRoleClient().from('companies').select('nip, regon').eq('id', doc.company_id).maybeSingle()
  const nips: PartyNips = {
    buyer: buyerNipFromNote(doc.verification_note),
    // Kontrahent faktury sprzedaży to nabywca, a kosztowej – sprzedawca
    seller: doc.document_type === 'sales_invoice' ? null : doc.ai_contractor_nip,
    other: doc.document_type === 'sales_invoice' ? doc.ai_contractor_nip : null,
  }
  return findOtherOwnCompany(userId, nips, { id: doc.company_id, nip: (company?.nip as string | null) ?? null, regon: (company?.regon as string | null) ?? null })
}
