import { createServiceRoleClient } from '@/lib/supabase/server'
import { putPrivateFile } from '@/lib/storage/private-blob'
import { analyzeDocument, type DocumentAnalysis } from '@/lib/documents/analyze'
import { upsertPolicyFromDocument } from '@/lib/documents/policy'
import type { WaContext, WaMedia, WhatsAppAction } from '../router'
import { protocolFromDocument } from './protocol'
import { applyPaidOnSpotToDocument, SPOT_METHOD_LABEL } from '@/lib/invoicing/paid-on-spot'

const SUPPORTED = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']

const KIND_LABEL: Record<string, string> = {
  cost_invoice: 'faktura kosztowa',
  sales_invoice: 'faktura sprzedaży',
  receipt: 'paragon',
  policy: 'polisa',
  contract: 'umowa',
  protocol: 'protokół odbioru',
  bank_statement: 'wyciąg bankowy',
  other: 'dokument',
}

/** Rodzaj dokumentu w aplikacji na podstawie odczytu AI i podpowiedzi z treści wiadomości. */
export function documentTypeFor(a: Pick<DocumentAnalysis, 'kind' | 'companyRole'> | null, hint: string): string {
  if (/\bpolis|ubezpiecz/.test(hint)) return 'policy'
  if (/\bparagon/.test(hint)) return 'receipt'
  if (/\bfaktur.*sprzedaz|\bsprzedaz/.test(hint)) return 'sales_invoice'
  if (/\bfaktur|\bkoszt/.test(hint) && (!a?.kind || a.kind === 'invoice' || a.kind === 'other')) return 'cost_invoice'
  switch (a?.kind) {
    case 'invoice':
      return a.companyRole === 'seller' ? 'sales_invoice' : 'cost_invoice'
    case 'receipt':
      return 'receipt'
    case 'policy':
      return 'policy'
    case 'contract':
      return 'contract'
    case 'protocol':
      return 'other'
    case 'bank':
      return 'bank_statement'
    default:
      return 'other'
  }
}

/** Zapisuje plik z WhatsApp w Dokumentach firmy (z odczytem AI). Zwraca linijkę odpowiedzi. */
export async function saveWhatsAppDocument(ctx: WaContext, m: WaMedia, index: number, opts: { skipProtocol?: boolean } = {}): Promise<string> {
  const companyId = ctx.company!.id
  const supabase = createServiceRoleClient()
  const bytes = m.bytes!
  const ext = m.contentType === 'application/pdf' ? 'pdf' : m.contentType.split('/')[1] || 'bin'
  const now = new Date()
  const y = now.getFullYear()
  const mo = String(now.getMonth() + 1).padStart(2, '0')
  const name = `whatsapp-${now.toISOString().slice(0, 10)}-${Date.now()}-${index}.${ext}`
  const path = `documents/${companyId}/${y}/${mo}/${name}`
  const blob = await putPrivateFile(path, Buffer.from(bytes), m.contentType)

  const analysis = await analyzeDocument({
    file: { bytes, mime: m.contentType, name },
    company: { name: ctx.company!.name, nip: ctx.company!.nip },
    hint: [ctx.text],
    companyId,
  })
  const type = documentTypeFor(analysis, ctx.normalized)

  const { data: doc, error } = await supabase
    .from('documents')
    .insert({
      company_id: companyId,
      file_name: analysis.counterparty ? `${KIND_LABEL[type] ?? 'dokument'} – ${analysis.counterparty}`.slice(0, 200) : name,
      original_file_name: name,
      document_type: type,
      description: ctx.text ? ctx.text.slice(0, 5000) : null,
      file_path: path,
      file_url: blob.url,
      mime_type: m.contentType,
      file_size: bytes.length,
      status: 'received',
      source: 'whatsapp',
      uploaded_by: ctx.user!.id,
      month: (analysis.date ?? now.toISOString()).slice(0, 7),
      amount: analysis.amount,
      currency: analysis.amount === null ? null : analysis.currency ?? 'PLN',
      doc_date: analysis.date,
      counterparty: analysis.counterparty,
      verification_status: analysis.verification,
      verification_note: analysis.note,
      tax_authority: analysis.authority,
      ai_invoice_number: analysis.number,
      ai_issue_date: analysis.date,
      ai_contractor_nip: analysis.counterpartyNip,
      ai_contractor_name: analysis.counterparty,
      ai_gross_amount: analysis.amount,
      ai_currency: analysis.currency,
      ai_confidence: analysis.confidence,
      is_test_data: false,
    })
    .select('id')
    .single()
  if (error || !doc) {
    console.error('[whatsapp/document] zapis dokumentu:', error?.message)
    return '❌ Nie udało się zapisać pliku. Spróbuj ponownie albo dodaj go w aplikacji.'
  }
  if (ctx.messageId) {
    await supabase
      .from('whatsapp_messages')
      .update({ processed: true, processed_at: new Date().toISOString(), document_type: type, document_id: doc.id })
      .eq('id', ctx.messageId)
  }

  const amount = analysis.amount !== null ? `, ${analysis.amount.toLocaleString('pl-PL', { minimumFractionDigits: 2 })} ${analysis.currency ?? 'PLN'}` : ''
  const who = analysis.counterparty ? ` od ${analysis.counterparty}` : ''
  let line = `✅ Dodano: ${KIND_LABEL[type] ?? 'dokument'}${who}${analysis.number ? ` nr ${analysis.number}` : ''}${amount}.`

  // Zapłacono gotówką / kartą: oznacz zapłatę; karta bez pokrycia na wyciągu → do zwrotu płacącemu
  if (analysis.payment) {
    const m = await applyPaidOnSpotToDocument(doc.id, analysis.payment).catch(() => null)
    if (m) {
      line += ` Zapłacono: ${SPOT_METHOD_LABEL[m]}.`
      const { data: d } = await supabase.from('documents').select('refund_status').eq('id', doc.id).maybeSingle()
      if (d?.refund_status === 'to_refund') line += '\n⚠️ Na wyciągu firmy nie ma tej płatności kartą – prawdopodobnie z prywatnych środków, do zwrotu płacącemu.'
    }
  }

  if (type === 'policy') {
    if (!ctx.permissions.includes('finance')) {
      line += ' Do „Moje polisy” może ją dodać osoba z dostępem do finansów firmy.'
    } else if (analysis.policy) {
      const r = await upsertPolicyFromDocument({
        companyId,
        userId: ctx.user!.id,
        documentUrl: blob.url,
        documentName: name,
        description: ctx.text || null,
        data: analysis.policy,
      })
      if (r.policyId) {
        await supabase.from('documents').update({ insurance_policy_id: r.policyId }).eq('id', doc.id)
        line += ` ${r.message}`
      } else line += ` Polisa: ${r.message}`
    } else {
      line += ' Nie odczytałem danych polisy – uzupełnij ją w „Moje polisy”.'
    }
  }
  if (analysis.verification === 'to_verify' && analysis.kind !== 'protocol') line += `\n⚠️ ${analysis.note}`
  // Protokół odbioru robót: od razu szkic faktury sprzedaży do zatwierdzenia
  if (analysis.kind === 'protocol' && !opts.skipProtocol) {
    const draft = await protocolFromDocument(ctx, m).catch(e => {
      console.error('[whatsapp/document] protokół:', (e as Error).message)
      return null
    })
    if (draft) return draft
  }
  return line
}

export const documentAction: WhatsAppAction = {
  key: 'document',
  priority: 10,
  match: ctx => ctx.media.length > 0,
  handle: async ctx => {
    if (!ctx.user || !ctx.company) return null
    if (!ctx.permissions.includes('documents')) {
      return { intent: 'document', reply: `Nie masz uprawnień do dodawania dokumentów w firmie ${ctx.company.name}. Poproś właściciela o dostęp.` }
    }
    const files = ctx.media.filter(m => m.bytes && SUPPORTED.includes(m.contentType)).slice(0, 5)
    if (!files.length) {
      return { intent: 'document', reply: 'Ten rodzaj pliku nie jest obsługiwany. Wyślij zdjęcie (JPG, PNG) albo PDF.' }
    }
    return {
      intent: 'document',
      reply: `📄 Mam ${files.length === 1 ? 'plik' : `${files.length} pliki`} dla firmy ${ctx.company.name}. Odczytuję i za chwilę napiszę, co dodałem.`,
      background: async () => {
        const lines: string[] = []
        for (let i = 0; i < files.length; i++) {
          try {
            lines.push(await saveWhatsAppDocument(ctx, files[i], i))
          } catch (e) {
            console.error('[whatsapp/document]', (e as Error).message)
            lines.push('❌ Nie udało się odczytać jednego z plików. Dodaj go w aplikacji.')
          }
        }
        return lines.join('\n\n')
      },
    }
  },
}
