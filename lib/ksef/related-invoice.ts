import { readChecked } from '@/lib/supabase/checked'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { leaseInvoiceText } from '@/lib/leases/core'
import { readInvoiceDoc } from '@/lib/invoice-doc'

/**
 * Dokument (nota odsetkowa, korekta, dopłata) dotyczący jednej albo WIELU innych faktur zakupowych.
 * Tabela invoice_relations: invoice_id (dokument) → related_invoice_id (faktura, której dotyczy) + kwota i dni opóźnienia
 * odczytane z pozycji dokumentu. ksef_imported_invoices.related_invoice_set_at ≠ null = ktoś zmieniał powiązania ręcznie,
 * więc automat już tego dokumentu nie rusza.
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
export interface RelationRow extends RelatedRow {
  amount: number | null
  days_late: number | null
  source: string
}

const ROW = 'id, invoice_number, issue_date, gross_amount, currency, payment_status, seller_name'
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** Pozycje dokumentu: opis i kwota pozycji (brutto, inaczej netto). */
export function documentLines(xml: string | null | undefined): { text: string; amount: number | null }[] {
  const doc = readInvoiceDoc(xml)
  if (!doc) return []
  return doc.lines
    .filter(l => l.name)
    .map(l => {
      const raw = l.gross ?? l.net
      const n = raw === undefined ? NaN : Number(raw.replace(',', '.'))
      return { text: l.name, amount: Number.isFinite(n) ? n : null }
    })
}

/** Tekst dokumentu do szukania numerów innych faktur: uwagi, opis AI, pozycje i dodatkowe opisy z XML. */
export function invoiceSearchText(inv: {
  notes?: string | null
  ai_description?: string | null
  xml_content?: string | null
}): string {
  return [inv.notes ?? '', inv.ai_description ?? '', leaseInvoiceText(inv.xml_content ?? null)].join(' | ')
}

/** Numer faktury występuje w tekście jako całość (nie fragment dłuższego numeru). */
export function numberInText(num: string | null | undefined, text: string): boolean {
  const n = String(num ?? '').trim()
  if (n.replace(/[^A-Za-z0-9]/g, '').length < 4) return false
  return new RegExp(`(?<![A-Za-z0-9/\\-])${escape(n)}(?![A-Za-z0-9/\\-])`, 'i').test(text)
}

/** Dni opóźnienia z opisu pozycji: „6 dni opóźnienia”, „9 dní omeškania”, „6 днів прострочення”. */
export function daysLateIn(text: string): number | null {
  const m =
    /(\d{1,4})\s*(?:dni|dzień|dnia|dní|deň|dňa|днів|дні|день|дн\.|days?)(?![A-Za-z\u00C0-\u024F\u0400-\u04FF])/i.exec(
      text,
    )
  return m ? Number(m[1]) : null
}

export interface FoundRelation {
  related_invoice_id: string
  amount: number | null
  days_late: number | null
  description: string | null
}

/**
 * Wszystkie faktury z listy, których numery są w dokumencie. Dla każdej: suma kwot pozycji, które ją wymieniają,
 * i dni opóźnienia (najdłuższe) – np. nota odsetkowa za dwie raty leasingu → dwie faktury, każda ze swoimi odsetkami.
 */
export function findReferencedAll(
  doc: {
    notes?: string | null
    ai_description?: string | null
    xml_content?: string | null
    invoice_number?: string | null
  },
  candidates: { id: string; invoice_number: string | null }[],
): FoundRelation[] {
  const text = invoiceSearchText(doc)
  const lines = documentLines(doc.xml_content)
  const out: FoundRelation[] = []
  const seen = new Set<string>()
  for (const c of candidates) {
    if (!c.invoice_number || c.invoice_number === doc.invoice_number || seen.has(c.id)) continue
    if (!numberInText(c.invoice_number, text)) continue
    seen.add(c.id)
    const mine = lines.filter(l => numberInText(c.invoice_number, l.text))
    const amounts = mine.map(l => l.amount).filter((a): a is number => a !== null)
    const days = mine.map(l => daysLateIn(l.text)).filter((d): d is number => d !== null)
    out.push({
      related_invoice_id: c.id,
      amount: amounts.length ? Math.round(amounts.reduce((s, a) => s + a, 0) * 100) / 100 : null,
      days_late: days.length ? Math.max(...days) : null,
      description: mine.length
        ? mine
            .map(l => l.text)
            .join(' | ')
            .slice(0, 500)
        : null,
    })
  }
  return out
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
  related_invoice_set_at?: string | null
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function sameSeller(q: any, inv: Inv): any {
  return inv.seller_nip
    ? q.eq('seller_nip', inv.seller_nip)
    : inv.seller_name
      ? q.eq('seller_name', inv.seller_name)
      : null
}

async function saveAuto(companyId: string, docId: string, found: FoundRelation[]): Promise<boolean> {
  if (!found.length) return false
  const { error } = await createServiceRoleClient()
    .from('invoice_relations')
    .upsert(
      found.map(f => ({ company_id: companyId, invoice_id: docId, ...f, source: 'auto' })),
      { onConflict: 'invoice_id,related_invoice_id', ignoreDuplicates: true },
    )
  return !error
}

/**
 * Automatyczne powiązania przy otwarciu faktury: (1) ta faktura/nota wymienia w treści numery innych faktur tego samego
 * dostawcy, (2) późniejsze dokumenty tego dostawcy (np. noty) wymieniają numer tej faktury. Zwraca true, gdy coś zapisano.
 */
export async function autoLinkRelated(inv: Inv): Promise<boolean> {
  if (inv.subject_type !== 'Subject2') return false
  const supabase = createServiceRoleClient()
  let changed = false
  if (!inv.related_invoice_set_at) {
    const { count } = await supabase
      .from('invoice_relations')
      .select('id', { count: 'exact', head: true })
      .eq('invoice_id', inv.id)
    if (!count) {
      const q = sameSeller(
        supabase
          .from('ksef_imported_invoices')
          .select('id, invoice_number')
          .eq('company_id', inv.company_id)
          .eq('subject_type', 'Subject2')
          .neq('id', inv.id),
        inv,
      )
      if (q) {
        const { data } = await readChecked(q.order('issue_date', { ascending: false }).limit(500))
        const { data: back } = await readChecked(
          supabase.from('invoice_relations').select('invoice_id').eq('related_invoice_id', inv.id),
        )
        const pointingHere = new Set((back ?? []).map(b => String(b.invoice_id)))
        const list = ((data ?? []) as { id: string; invoice_number: string | null }[]).filter(
          c => !pointingHere.has(c.id),
        )
        if (await saveAuto(inv.company_id, inv.id, findReferencedAll(inv, list))) changed = true
      }
    }
  }
  if (inv.invoice_number && inv.invoice_number.replace(/[^A-Za-z0-9]/g, '').length >= 4) {
    let q = sameSeller(
      supabase
        .from('ksef_imported_invoices')
        .select('id, invoice_number, notes, ai_description, xml_content, related_invoice_set_at')
        .eq('company_id', inv.company_id)
        .eq('subject_type', 'Subject2')
        .neq('id', inv.id)
        .is('related_invoice_set_at', null),
      inv,
    )
    if (q) {
      if (inv.issue_date) q = q.gte('issue_date', inv.issue_date)
      const { data } = await readChecked(q.order('issue_date', { ascending: true }).limit(60))
      const docs = ((data ?? []) as Inv[]).filter(d => numberInText(inv.invoice_number, invoiceSearchText(d)))
      if (docs.length) {
        const { data: had } = await readChecked(
          supabase
            .from('invoice_relations')
            .select('invoice_id')
            .in(
              'invoice_id',
              docs.map(d => d.id),
            ),
        )
        const done = new Set((had ?? []).map(h => String(h.invoice_id)))
        for (const d of docs) {
          if (done.has(d.id)) continue
          // Cały dokument naraz – nota za kilka faktur łączy się od razu ze wszystkimi
          const { data: cands } = await readChecked(
            sameSeller(
              supabase
                .from('ksef_imported_invoices')
                .select('id, invoice_number')
                .eq('company_id', inv.company_id)
                .eq('subject_type', 'Subject2')
                .neq('id', d.id),
              inv,
            )!.limit(500),
          )
          if (
            await saveAuto(
              inv.company_id,
              d.id,
              findReferencedAll(d, (cands ?? []) as { id: string; invoice_number: string | null }[]),
            )
          )
            changed = true
        }
      }
    }
  }
  return changed
}

async function rowsFor(ids: string[]): Promise<Map<string, RelatedRow>> {
  if (!ids.length) return new Map()
  const { data } = await readChecked(createServiceRoleClient().from('ksef_imported_invoices').select(ROW).in('id', ids))
  return new Map(((data ?? []) as RelatedRow[]).map(r => [r.id, r]))
}

export async function relatedView(inv: Inv, search?: string) {
  const supabase = createServiceRoleClient()
  const [rel, from, opts] = await Promise.all([
    supabase
      .from('invoice_relations')
      .select('related_invoice_id, amount, days_late, source')
      .eq('invoice_id', inv.id)
      .eq('company_id', inv.company_id),
    supabase
      .from('invoice_relations')
      .select('invoice_id, amount, days_late, source')
      .eq('related_invoice_id', inv.id)
      .eq('company_id', inv.company_id),
    (() => {
      let q = supabase
        .from('ksef_imported_invoices')
        .select(ROW)
        .eq('company_id', inv.company_id)
        .eq('subject_type', 'Subject2')
        .neq('id', inv.id)
      const s = (search ?? '')
        .trim()
        .replace(/[%,()*"\\:]/g, ' ')
        .trim()
      if (s) q = q.or(`invoice_number.ilike.%${s}%,seller_name.ilike.%${s}%`)
      else {
        const same = sameSeller(q, inv)
        if (same) q = same
      }
      return q.order('issue_date', { ascending: false }).limit(30)
    })(),
  ])
  const relRows = (rel.data ?? []) as {
    related_invoice_id: string
    amount: number | null
    days_late: number | null
    source: string
  }[]
  const fromRows = (from.data ?? []) as {
    invoice_id: string
    amount: number | null
    days_late: number | null
    source: string
  }[]
  const map = await rowsFor([...relRows.map(r => r.related_invoice_id), ...fromRows.map(r => r.invoice_id)])
  const join = (
    id: string,
    r: { amount: number | null; days_late: number | null; source: string },
  ): RelationRow | null => {
    const row = map.get(id)
    return row
      ? { ...row, amount: r.amount === null ? null : Number(r.amount), days_late: r.days_late, source: r.source }
      : null
  }
  const byDate = (a: RelationRow, b: RelationRow) =>
    String(a.issue_date ?? '').localeCompare(String(b.issue_date ?? ''))
  return {
    related: relRows
      .map(r => join(r.related_invoice_id, r))
      .filter((r): r is RelationRow => !!r)
      .sort(byDate),
    linked_from: fromRows
      .map(r => join(r.invoice_id, r))
      .filter((r): r is RelationRow => !!r)
      .sort(byDate),
    options: (opts.data ?? []) as RelatedRow[],
  }
}
