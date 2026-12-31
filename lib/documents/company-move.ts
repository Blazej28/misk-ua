import { copyFileToCompany, deleteStoredFiles, queueStoredFiles } from '@/lib/storage/retention'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { strongestMembership } from '@/lib/auth/company-access'
import { effectivePermissions, type Permission } from '@/lib/team'
import {
  buyerNipFromNote,
  idDigits,
  otherOwnCompanyForDocument,
  type CompanyMatch,
  type OwnCompany,
  type PartyNips,
} from './company-nip-core'
import { CM_T } from './company-move-texts'

/**
 * Dokument dla innej firmy tej samej osoby (identyfikator na dokumencie ≠ aktywnej firmy, = innej firmy osoby):
 * WhatsApp, e-mail i czat MiSKi zapisują go od razu w tamtej firmie; „Moje dokumenty → ⋯” przenosi zapisany wcześniej.
 */
const PURCHASE_TYPES = ['cost_invoice', 'receipt']

/** Firmy osoby, w których może dodawać dokumenty. */
export async function ownDocumentCompanies(userId: string): Promise<(OwnCompany & { permissions: Permission[] })[]> {
  const supabase = createServiceRoleClient()
  const { data: rows } = await supabase
    .from('company_users')
    .select('company_id, role, permissions')
    .eq('user_id', userId)
  const ids = [...new Set((rows ?? []).map(r => String(r.company_id)))]
  if (!ids.length) return []
  const { data: companies } = await supabase
    .from('companies')
    .select('id, name, nip')
    .in('id', ids)
    .is('deleted_at', null)
  return (companies ?? [])
    .map(c => {
      const cu = strongestMembership(
        (rows ?? []).filter(r => r.company_id === c.id) as { role: string; permissions: string[] | null }[],
      )
      return {
        id: String(c.id),
        name: String(c.name ?? ''),
        nip: (c.nip as string | null) ?? null,
        permissions: cu ? effectivePermissions(cu.role, cu.permissions) : [],
      }
    })
    .filter(c => c.permissions.includes('documents'))
}

/** Inna firma osoby, której NIP jest na dokumencie (null, gdy dokument pasuje do aktywnej firmy albo do żadnej). */
export async function findOtherOwnCompany(
  userId: string,
  nips: PartyNips | null | undefined,
  current: { id: string; nip: string | null; regon?: string | null },
): Promise<(CompanyMatch & { permissions: Permission[] }) | null> {
  if (!nips || ![nips.buyer, nips.seller, nips.other].some(n => idDigits(n).length >= 8 && idDigits(n).length <= 10))
    return null
  return otherOwnCompanyForDocument(nips, current, await ownDocumentCompanies(userId)) as
    (CompanyMatch & { permissions: Permission[] }) | null
}

/**
 * Przenosi dokument do innej firmy osoby. Plik jest kopiowany do folderu nowej firmy (stary usuwany),
 * zdjęty jest projekt starej firmy i wynik odczytu zakupu – zakup powstaje od nowa w firmie docelowej.
 */
export async function moveDocumentToCompany(
  documentId: string,
  targetCompanyId: string,
): Promise<{ ok: true; companyName: string; type: string } | { ok: false; error: string }> {
  const supabase = createServiceRoleClient()
  const { data: doc } = await supabase
    .from('documents')
    .select('id, company_id, document_type, ksef_invoice_id, sales_invoice_id, related_invoice_id, file_path')
    .eq('id', documentId)
    .maybeSingle()
  if (!doc) return { ok: false, error: CM_T.gone }
  const { data: target } = await supabase.from('companies').select('id, name').eq('id', targetCompanyId).maybeSingle()
  if (!target) return { ok: false, error: CM_T.gone }
  if (doc.company_id === targetCompanyId)
    return { ok: true, companyName: String(target.name), type: String(doc.document_type) }
  // Już zaksięgowany w starej firmie (faktura w Zakupach / Sprzedaży): nie przenosimy samego pliku, bo faktura zostałaby osierocona
  if (doc.ksef_invoice_id || doc.sales_invoice_id || doc.related_invoice_id) return { ok: false, error: CM_T.booked }
  // Plik idzie z dokumentem do folderu nowej firmy: usunięcie starej firmy nie może zabrać pliku nowej (C-09)
  const oldPath = (doc.file_path as string | null) ?? null
  const copied = oldPath ? await copyFileToCompany(oldPath, targetCompanyId) : null
  // Jedno zlecenie na oba pliki: po zmianie znika ten, na który nie wskazuje już żaden dokument
  const files = copied ? await queueStoredFiles([oldPath, copied.path]) : null
  if (copied && !files?.queued) {
    await deleteStoredFiles([copied.path])
    return { ok: false, error: CM_T.moveFailed }
  }
  const { error } = await supabase
    .from('documents')
    .update({
      company_id: targetCompanyId,
      ...(copied ? { file_path: copied.path, file_url: copied.url } : {}),
      project_id: null,
      verification_status: 'ok',
      verification_note: CM_T.movedNote,
      purchase_ai_at: null,
      purchase_ai_error: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', documentId)
    .eq('company_id', doc.company_id)
  await files?.run()
  if (error) return { ok: false, error: CM_T.moveFailed }
  return { ok: true, companyName: String(target.name), type: String(doc.document_type) }
}

/** Po przeniesieniu: faktura kosztowa / paragon → Zakupy firmy docelowej, powiadomienie jej księgowej. */
export async function afterMove(o: {
  documentId: string
  companyId: string
  type: string
  userId: string
  source: 'whatsapp' | 'email' | 'app'
}) {
  const { notifyAccountantsNewDocuments } = await import('./flow-server')
  await notifyAccountantsNewDocuments({
    companyId: o.companyId,
    actorId: o.userId,
    source: o.source === 'app' ? 'upload' : o.source,
  }).catch(() => undefined)
  if (PURCHASE_TYPES.includes(o.type)) {
    const { promotePhotoPurchase } = await import('./photo-purchase')
    await promotePhotoPurchase(o.documentId, { force: true }).catch(e =>
      console.error('[documents/company-move] zakup:', (e as Error).message),
    )
  }
}

/** Moje dokumenty → ⋯ → „Przenieś do firmy X”: firma osoby z NIP nabywcy / kontrahenta zapisanym przy dokumencie. */
export async function moveTargetForDocument(
  userId: string,
  doc: {
    company_id: string
    verification_note: string | null
    ai_contractor_nip: string | null
    document_type: string
  },
) {
  const { data: company } = await createServiceRoleClient()
    .from('companies')
    .select('nip')
    .eq('id', doc.company_id)
    .maybeSingle()
  const nips: PartyNips = {
    buyer: buyerNipFromNote(doc.verification_note),
    // Kontrahent faktury sprzedaży to nabywca, a kosztowej – sprzedawca
    seller: doc.document_type === 'sales_invoice' ? null : doc.ai_contractor_nip,
    other: doc.document_type === 'sales_invoice' ? doc.ai_contractor_nip : null,
  }
  return findOtherOwnCompany(userId, nips, { id: doc.company_id, nip: (company?.nip as string | null) ?? null })
}
