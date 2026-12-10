import { createServiceRoleClient } from '@/lib/supabase/server'
import { leaseInvoiceText } from '@/lib/leases/core'

/**
 * Faktura powiązana z inną fakturą zakupową (np. nota odsetkowa do faktury za ratę leasingu, korekta, dopłata).
 * Kolumny: ksef_imported_invoices.related_invoice_id + related_invoice_set_at (migracja „powiązana faktura”).
 * related_invoice_set_at = null → powiązanie rozpoznane automatycznie z treści dokumentu (albo brak);
 * po ręcznym wyborze lub „Odłącz” automat już tej faktury nie zmienia.
 */

export interface RelatedRow {
  id: string
  invoice_number: string | null
  issue_date: string | null
  gross_amount: number | null
  currency: string | null
  payment_status: string | null
  seller_name: string | null
}

const ROW = 'id, invoice_number, issue_date, gross_amount, currency, payment_status, seller_name'
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Tekst dokumentu do szukania numeru innej faktury: uwagi, opis AI, pozycje i dodatkowe opisy z XML. */
export function invoiceSearchText(inv: { notes?: string | null; ai_description?: string | null; xml_content?: string | null }): string {
  return [inv.notes ?? '', inv.ai_description ?? '', leaseInvoiceText(inv.xml_content ?? null)].join(' | ')
}

/** Numer faktury występuje w tekście jako całość (nie fragment dłuższego numeru). */
export function numberInText(num: string | null | undefined, text: string): boolean {
  const n = String(num ?? '').trim()
  if (n.replace(/[^A-Za-z0-9]/g, '').length < 4) return false
  return new RegExp(`(?<![A-Za-z0-9/\\-])${escape(n)}(?![A-Za-z0-9/\\-])`, 'i').test(text)
}

/** Jedyna faktura z listy, której numer jest w tekście (przy kilku pasujących – brak, żeby nie zgadywać). */
export function findReferenced(text: string, candidates: { id: string; invoice_number: string | null }[], selfNumber?: string | null): string | null {
  const hits = candidates.filter(c => c.invoice_number && c.invoice_number !== selfNumber && numberInText(c.invoice_number, text))
  return hits.length === 1 ? hits[0].id : null
}

type Inv = {
  id: string
  company_id: string
  subject_type: string | null
  seller_nip: string | null
  seller_name: string | null
  invoice_number: string | null
  issue_date: string | null
  notes?: string | null
  ai_description?: string | null
  xml_content?: string | null
  related_invoice_id?: string | null
  related_invoice_set_at?: string | null
}

function sameSeller(q: any, inv: Inv) {
  return inv.seller_nip ? q.eq('seller_nip', inv.seller_nip) : inv.seller_name ? q.eq('seller_name', inv.seller_name) : null
}

/**
 * Automatyczne powiązania dla otwartej faktury: (1) ta faktura wskazuje w treści numer innej faktury tego samego dostawcy,
 * (2) późniejsze dokumenty tego dostawcy (np. noty) wskazują numer tej faktury. Zwraca true, gdy coś zapisano.
 */
export async function autoLinkRelated(inv: Inv): Promise<boolean> {
  if (inv.subject_type !== 'Subject2') return false
  const supabase = createServiceRoleClient()
  let changed = false
  const base = () => supabase.from('ksef_imported_invoices').select('id, invoice_number, related_invoice_id').eq('company_id', inv.company_id).eq('subject_type', 'Subject2').neq('id', inv.id)
  if (!inv.related_invoice_id && !inv.related_invoice_set_at) {
    const q = sameSeller(base(), inv)
    if (q) {
      const { data } = await q.order('issue_date', { ascending: false }).limit(500)
      const list = ((data ?? []) as { id: string; invoice_number: string | null; related_invoice_id: string | null }[]).filter(c => c.related_invoice_id !== inv.id)
      const hit = findReferenced(invoiceSearchText(inv), list, inv.invoice_number)
      if (hit) {
        const { error } = await supabase.from('ksef_imported_invoices').update({ related_invoice_id: hit }).eq('id', inv.id).is('related_invoice_id', null)
        if (!error) changed = true
      }
    }
  }
  if (inv.invoice_number && inv.invoice_number.replace(/[^A-Za-z0-9]/g, '').length >= 4) {
    let q = supabase
      .from('ksef_imported_invoices')
      .select('id, invoice_number, notes, ai_description, xml_content')
      .eq('company_id', inv.company_id)
      .eq('subject_type', 'Subject2')
      .neq('id', inv.id)
      .is('related_invoice_id', null)
      .is('related_invoice_set_at', null)
    q = sameSeller(q, inv)
    if (q) {
      if (inv.issue_date) q = q.gte('issue_date', inv.issue_date)
      const { data } = await q.order('issue_date', { ascending: true }).limit(60)
      for (const d of (data ?? []) as Inv[]) {
        if (!numberInText(inv.invoice_number, invoiceSearchText(d))) continue
        const { error } = await supabase.from('ksef_imported_invoices').update({ related_invoice_id: inv.id }).eq('id', d.id).is('related_invoice_id', null)
        if (!error) changed = true
      }
    }
  }
  return changed
}

export async function relatedView(inv: Inv, search?: string) {
  const supabase = createServiceRoleClient()
  const [rel, from, opts] = await Promise.all([
    inv.related_invoice_id ? supabase.from('ksef_imported_invoices').select(ROW).eq('id', inv.related_invoice_id).eq('company_id', inv.company_id).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from('ksef_imported_invoices').select(ROW).eq('company_id', inv.company_id).eq('related_invoice_id', inv.id).order('issue_date', { ascending: true }).limit(50),
    (() => {
      let q = supabase.from('ksef_imported_invoices').select(ROW).eq('company_id', inv.company_id).eq('subject_type', 'Subject2').neq('id', inv.id)
      const s = (search ?? '').trim().replace(/[%,()]/g, ' ').trim()
      if (s) q = q.or(`invoice_number.ilike.%${s}%,seller_name.ilike.%${s}%`)
      else {
        const same = sameSeller(q, inv)
        if (same) q = same
      }
      return q.order('issue_date', { ascending: false }).limit(30)
    })(),
  ])
  return {
    related: (rel.data as RelatedRow | null) ?? null,
    auto: !!inv.related_invoice_id && !inv.related_invoice_set_at,
    linked_from: (from.data ?? []) as RelatedRow[],
    options: (opts.data ?? []) as RelatedRow[],
  }
}
