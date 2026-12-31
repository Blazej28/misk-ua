import crypto from 'crypto'
import { assertAiBudget } from '@/lib/ai/budget'
import { generateText } from '@/lib/ai/private'
import { recordAiTokens } from '@/lib/billing/usage'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { buildInvoice, saveItems, type InvoiceInput } from './invoice-service'
import { whitelistAddress } from './protocol-draft'
import { splitAddress, todayPl } from './protocol-core'
import {
  PhotoAi,
  photoPrompt,
  photoWarnings,
  toPhotoInvoice,
  type PhotoDraftLine,
  type PhotoInvoice,
} from './invoice-photo-core'
import { withCompany } from '@/lib/company-link'
import { lookupCompanyByNip } from '@/lib/registry/company-lookup'
import { safeErrorText } from '@/lib/security/safe-error'
import { AI_MODELS } from '@/lib/ai/models'

/**
 * Faktura sprzedaży ze zdjęcia (wystawiona poza aplikacją: ręcznie albo w innym programie, bez KSeF):
 * AI czyta numer, daty, nabywcę, pozycje i płatność → szkic w Fakturach z ORYGINALNYM numerem i zdjęciem w załącznikach.
 * Zapis (wystawienie) i wysyłka do KSeF dopiero po potwierdzeniu użytkownika (WhatsApp: TAK / TAK BEZ KSEF, aplikacja: Wystaw).
 */

const MODELS = [process.env.PROTOCOL_AI_MODEL, AI_MODELS.smart, process.env.DOCUMENT_AI_MODEL, AI_MODELS.fast].filter(
  (m, i, a): m is string => !!m && a.indexOf(m) === i,
)
const ATTACHMENTS_BUCKET = 'invoice-attachments'
const APP_URL = () => (process.env.NEXT_PUBLIC_APP_URL || 'https://mojasuperksiegowa.pl').replace(/\/$/, '')
export const PHOTO_FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']

export async function readSalesInvoicePhoto(opts: {
  file: { bytes: Uint8Array; mime: string }
  company: { name: string; nip: string | null }
  companyId: string
  userId?: string | null
}): Promise<PhotoInvoice | { error: string }> {
  const { bytes, mime } = opts.file
  if (!PHOTO_FILE_TYPES.includes(mime)) return { error: 'Fakturę wyślij jako PDF albo zdjęcie (JPG, PNG)' }
  if (bytes.length > 20 * 1024 * 1024) return { error: 'Plik jest za duży (limit 20 MB)' }
  for (const model of MODELS) {
    try {
      await assertAiBudget(opts.companyId)
      const { text, usage } = await generateText({
        model,
        abortSignal: AbortSignal.timeout(50_000),
        maxOutputTokens: 3_000,
        messages: [
          {
            role: 'user',
            content: [
              mime === 'application/pdf'
                ? { type: 'file', data: bytes, mediaType: 'application/pdf' }
                : { type: 'image', image: bytes, mediaType: mime },
              { type: 'text', text: photoPrompt(opts.company) },
            ],
          },
        ],
      })
      await recordAiTokens({
        companyId: opts.companyId,
        userId: opts.userId,
        source: 'invoices',
        model: String(model),
        usage,
      })
      const m = text.match(/\{[\s\S]*\}/)
      if (!m) continue
      const r = PhotoAi.safeParse(JSON.parse(m[0]))
      if (r.success) return toPhotoInvoice(r.data, opts.company.nip)
    } catch (e) {
      console.error('[invoice-photo]', model, e instanceof Error ? e.message : e)
    }
  }
  return { error: 'Nie udało się odczytać faktury' }
}

/** Tworzy szkic faktury sprzedaży z odczytu zdjęcia; dokument (documentId) wiąże się ze szkicem. */
export async function createPhotoSalesDraft(opts: {
  companyId: string
  userId: string
  reading: PhotoInvoice
  file: { bytes: Uint8Array; mime: string; name: string }
  documentId?: string | null
  via?: 'whatsapp' | 'app'
}): Promise<{ invoiceId: string; line: PhotoDraftLine } | { error: string }> {
  const { companyId, reading: p } = opts
  if (!p.items.length) return { error: 'Nie odczytałem pozycji faktury' }
  const supabase = createServiceRoleClient()

  let addr = splitAddress(p.buyerAddress)
  // Nazwa nabywcy z rejestru (CEIDG, GUS/KRS, Biała lista) po NIP-ie – odręczny skrót ze zdjęcia nie trafia do KSeF.
  const reg = p.buyerNip ? await registryBuyer(p.buyerNip) : null
  const buyerName = reg?.name || p.buyerName
  if (reg?.address && !addr.address) addr = { address: reg.address, postal_code: reg.postal_code, city: reg.city }
  if (p.buyerNip && !addr.address) {
    const wl = await whitelistAddress(p.buyerNip)
    if (wl.address) addr = { address: wl.address, postal_code: wl.postal_code, city: wl.city }
  }
  const [{ data: accounts }, { data: company }] = await Promise.all([
    supabase
      .from('company_bank_accounts')
      .select('id, kind, is_default')
      .eq('company_id', companyId)
      .order('is_default', { ascending: false }),
    supabase.from('companies').select('city').eq('id', companyId).maybeSingle(),
  ])
  const account = (accounts ?? []).find(a => a.kind !== 'vat')
  const issueDate = p.issueDate ?? todayPl()
  const payment = p.paymentMethod === 'other' || !p.paymentMethod ? 'transfer' : p.paymentMethod
  const input: InvoiceInput = {
    company_id: companyId,
    kind: 'VAT',
    issue_date: issueDate,
    sale_date: p.saleDate ?? issueDate,
    due_date: p.dueDate ?? issueDate,
    place_of_issue: company?.city ?? null,
    payment_method: payment,
    payment_status: p.paid ? 'paid' : 'unpaid',
    bank_account_id: payment === 'transfer' ? (account?.id ?? null) : null,
    currency: p.currency,
    calc_from: p.calcFrom,
    buyer_id_type: p.buyerNip ? 'NIP' : 'NONE',
    buyer_nip: p.buyerNip,
    buyer_name: buyerName,
    buyer_address: addr.address,
    buyer_postal_code: addr.postal_code,
    buyer_city: addr.city,
    buyer_country: 'UA',
    // Bez „Uwag”: trafiłyby do stopki w KSeF i na PDF. Pochodzenie ze zdjęcia jest w source_protocol.kind = 'photo'.
    notes: null,
    items: p.items.map(i => ({
      name: i.name,
      unit: i.unit,
      quantity: i.quantity,
      unit_price: i.unit_price,
      vat_rate: i.vat_rate,
    })),
    // Podstawa zwolnienia z dołu faktury (stawka „zw”); bez niej szkic nie dałby się zatwierdzić
    exemption_type: p.exemptionBasis && /dyrektyw/i.test(p.exemptionBasis) ? 'dyrektywa' : 'ustawa',
    exemption_basis: p.exemptionBasis ?? null,
  }
  const built = buildInvoice(input, false)
  if ('errors' in built) return { error: built.errors[0] }
  const gross = Number(built.row.gross_total)
  const warnings = photoWarnings(p, Number.isFinite(gross) ? gross : null)

  const { data: row, error } = await supabase
    .from('sales_invoices')
    .insert({
      ...built.row,
      // Oryginalny numer z dokumentu – issueInvoice nie nadaje wtedy nowego
      number: p.number,
      status: 'draft',
      paid_at: p.paid ? issueDate : null,
      created_by: opts.userId,
      created_via: opts.via ?? 'whatsapp',
      source_protocol: { kind: 'photo', reading: p, warnings, document_id: opts.documentId ?? null },
    })
    .select('id')
    .single()
  if (error || !row) return { error: safeErrorText(error?.message) || 'Nie udało się zapisać szkicu' }
  const itemsErr = await saveItems(row.id, built.items)
  if (itemsErr) {
    await supabase.from('sales_invoices').delete().eq('id', row.id)
    return { error: itemsErr }
  }

  try {
    const ext = opts.file.mime === 'application/pdf' ? 'pdf' : opts.file.mime.split('/')[1] || 'jpg'
    const path = `${companyId}/app/${row.id}/${crypto.randomUUID().slice(0, 8)}-faktura.${ext}`
    const up = await supabase.storage
      .from(ATTACHMENTS_BUCKET)
      .upload(path, Buffer.from(opts.file.bytes), { contentType: opts.file.mime })
    if (!up.error) {
      await supabase.from('sales_invoice_attachments').insert({
        company_id: companyId,
        invoice_id: row.id,
        kind: 'other',
        file_name: `Zdjęcie faktury ${p.number ?? ''}`.trim().slice(0, 200) + `.${ext}`,
        storage_path: path,
        mime_type: opts.file.mime,
        size_bytes: opts.file.bytes.length,
        uploaded_by: opts.userId,
      })
    } else console.error('[invoice-photo] załącznik:', up.error.message)
  } catch (e) {
    console.error('[invoice-photo] załącznik:', (e as Error).message)
  }
  if (opts.documentId) {
    await supabase
      .from('documents')
      .update({ sales_invoice_id: row.id, document_type: 'sales_invoice' })
      .eq('id', opts.documentId)
  }

  return {
    invoiceId: row.id,
    line: {
      number: p.number,
      buyerName,
      buyerNip: p.buyerNip,
      buyerFromRegistry: !!reg?.name && reg.name !== p.buyerName,
      gross,
      currency: p.currency,
      issueDate,
      paymentMethod: p.paymentMethod,
      paid: p.paid,
      warnings,
      link: withCompany(`${APP_URL()}/invoices/sales/${row.id}`, companyId),
    },
  }
}

/** Dane nabywcy z rejestrów po NIP-ie (najwyżej 8 s); null, gdy rejestr nie odpowiedział albo nie zna NIP-u. */
async function registryBuyer(
  nip: string,
): Promise<{ name: string; address: string | null; postal_code: string | null; city: string | null } | null> {
  try {
    const r = await Promise.race([lookupCompanyByNip(nip), new Promise<null>(res => setTimeout(() => res(null), 8000))])
    if (!r || !r.ok || !r.data.name?.trim()) return null
    const d = r.data
    return {
      name: d.name.trim(),
      address: d.street?.trim() || null,
      postal_code: d.postalCode?.trim() || null,
      city: d.city?.trim() || null,
    }
  } catch {
    return null
  }
}
