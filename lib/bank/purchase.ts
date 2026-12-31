import { readChecked } from '@/lib/supabase/checked'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { fetchAllByKey } from '@/lib/supabase/fetch-all'
import { purchaseStatus, type PurchaseInvoice } from './purchase-rank'
import type { BankTx } from './matching'
import { round2 } from '@/lib/utils'

/**
 * Zapłaty faktur zakupowych z wyciągu. Powiązania są w purchase_invoice_payments,
 * a paid_amount / payment_status faktury zmieniamy o kwotę powiązania (żeby nie skasować
 * oznaczeń „zapłacona” wprowadzonych ręcznie na liście faktur).
 */

const PURCHASE_COLS =
  'id, company_id, invoice_number, ksef_number, seller_name, seller_nip, issue_date, currency, net_amount, vat_amount, gross_amount, gross_pln, paid_amount, payment_status, subject_type, review_status'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function toPurchase(r: any): PurchaseInvoice {
  return {
    id: r.id,
    number: r.invoice_number ?? null,
    ksef_number: r.ksef_number ?? null,
    seller_name: r.seller_name ?? null,
    seller_nip: r.seller_nip ?? null,
    issue_date: r.issue_date ?? null,
    currency: r.currency ?? 'UAH',
    net: Number(r.net_amount ?? 0),
    vat: Number(r.vat_amount ?? 0),
    gross: Number(r.gross_amount ?? 0),
    gross_pln: r.gross_pln == null ? null : Number(r.gross_pln),
    paid_amount: Number(r.paid_amount ?? 0),
    payment_status: r.payment_status ?? 'unpaid',
  }
}

/** Niezapłacone (lub częściowo zapłacone) faktury zakupowe firmy z KSeF. */
export async function openPurchaseInvoices(companyId: string): Promise<PurchaseInvoice[]> {
  // Stronami i z błędem na wierzchu: przy ponad 1000 otwartych faktur najstarsze nie dostawały dopasowania,
  // a awaria odczytu wyglądała jak „wszystko zapłacone”
  // Strony po kluczu (indeks ksef_imported_invoices_open_idx, migracja 539): przez OFFSET każda strona czytała od nowa
  // poprzednie. Kolejność jak dawniej: najnowsze pierwsze, bez daty na początku, przy tej samej dacie po id.
  const rows = await fetchAllByKey<Record<string, unknown>>((after, size) => {
    const q = createServiceRoleClient()
      .from('ksef_imported_invoices')
      .select(PURCHASE_COLS)
      .eq('company_id', companyId)
      .eq('subject_type', 'Subject2')
      .in('payment_status', ['unpaid', 'partial', 'transfer_ordered'])
      .not('review_status', 'in', '(rejected,hidden)')
      .gt('gross_amount', 0)
      .order('id')
      .limit(size)
    return after ? q.gt('id', after) : q
  }, 'id')
  // Sortowanie jest stabilne, a wiersze przyszły po id
  const day = (r: Record<string, unknown>) => (r.issue_date ? String(r.issue_date) : '9999-99-99')
  return rows.sort((a, b) => (day(a) < day(b) ? 1 : day(a) > day(b) ? -1 : 0)).map(toPurchase)
}

/** Jedna faktura zakupowa tej firmy (null, gdy nie istnieje, jest z innej firmy albo nie jest zakupowa). */
export async function loadPurchase(companyId: string, id: string): Promise<PurchaseInvoice | null> {
  const { data } = await readChecked(
    createServiceRoleClient()
      .from('ksef_imported_invoices')
      .select(PURCHASE_COLS)
      .eq('id', id)
      .eq('company_id', companyId)
      .eq('subject_type', 'Subject2')
      .maybeSingle(),
  )
  return data ? toPurchase(data) : null
}

export async function addPaid(invoiceId: string, delta: number, date: string | null) {
  const supabase = createServiceRoleClient()
  // Zmiana o kwotę z warunkiem „paid_amount jak przy odczycie”: dwa równoczesne dopasowania różnych przelewów do tej
  // samej faktury nie gubią jednej zapłaty (odczyt-zapis bez warunku nadpisywał kwotę – test)
  for (let attempt = 0; attempt < 8; attempt++) {
    const { data: inv, error: readErr } = await supabase
      .from('ksef_imported_invoices')
      .select('gross_amount, paid_amount, paid_at')
      .eq('id', invoiceId)
      .maybeSingle()
    if (readErr) throw new Error(readErr.message)
    if (!inv) return
    const gross = Number(inv.gross_amount ?? 0)
    const paid = round2(Math.max(0, Number(inv.paid_amount ?? 0) + delta))
    const status = purchaseStatus(gross, paid)
    const q = supabase
      .from('ksef_imported_invoices')
      .update({
        paid_amount: paid || null,
        payment_status: status,
        paid_at: status === 'paid' ? (delta > 0 ? date : inv.paid_at) : null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', invoiceId)
    const { data: done, error } = await (
      inv.paid_amount === null || inv.paid_amount === undefined
        ? q.is('paid_amount', null)
        : q.eq('paid_amount', inv.paid_amount)
    ).select('id')
    if (error) throw new Error(error.message)
    if (done?.length) {
      // Płatność jest na koncie firmy: pytanie „Czy to zakup firmy?” znika
      if (delta > 0)
        await supabase
          .from('ksef_imported_invoices')
          .update({ own_check: null })
          .eq('id', invoiceId)
          .eq('own_check', 'ask')
      return
    }
  }
  throw new Error('Faktura zakupowa jest właśnie zmieniana w innym oknie – spróbuj ponownie')
}

export interface PurchasePart {
  id: string
  amount: number
  split_payment?: boolean
  vat_amount?: number | null
  /** kwota z operacji (waluta rachunku), gdy faktura jest w innej walucie; amount jest wtedy w walucie faktury */
  tx_amount?: number
}

/** Wiąże wydatek z wyciągu z fakturami zakupowymi (faktury muszą być sprawdzone wcześniej: ta sama firma, Subject2). */
export async function applyPurchaseMatch(tx: BankTx, parts: PurchasePart[], userId: string | null) {
  if (tx.amount >= 0) throw new Error('Z fakturą zakupową można powiązać tylko wydatek')
  const free = round2(Math.abs(tx.amount) - tx.matched_amount)
  const total = round2(parts.reduce((s, p) => s + (p.tx_amount ?? p.amount), 0))
  if (total <= 0) throw new Error('Kwota dopasowania musi być większa od zera')
  if (total > free + 0.005) throw new Error(`Do rozliczenia zostało ${free.toFixed(2)} ${tx.currency}`)
  const rows = parts.map(p => ({
    id: p.id,
    amount: round2(p.amount),
    tx_amount: p.tx_amount === undefined ? null : round2(p.tx_amount),
    split_payment: !!p.split_payment,
    vat_amount: p.vat_amount ?? null,
    note:
      [
        p.tx_amount !== undefined ? `zapłacono ${round2(p.tx_amount).toFixed(2)} ${tx.currency}` : null,
        tx.counterparty_name,
        tx.title,
      ]
        .filter(Boolean)
        .join(' · ')
        .slice(0, 500) || null,
  }))
  // Jedna transakcja bazy (migracja 482): blokada operacji i faktur, ile zostało do zapłaty ze stanu w bazie
  // (dwa równoczesne „Dopasuj ponownie” nie zapłacą faktury dwa razy), zapłaty i statusy – wszystko albo nic
  const { data, error } = await createServiceRoleClient().rpc('misk_bank_match_purchase', {
    p_tx: tx.id,
    p_company: tx.company_id,
    p_expected: round2(tx.matched_amount),
    p_parts: rows,
    p_user: userId,
  })
  if (error) throw new Error(error.message)
  return Number(data)
}

/**
 * Cofa powiązania wydatku z fakturami zakupowymi (zwraca, czy coś było do cofnięcia). Bez blokady automatu –
 * dla przeglądu wyciągów i przedpłat; „Cofnij” kliknięte przez osobę to undoMatch().
 */
export async function undoPurchaseMatch(tx: BankTx): Promise<boolean> {
  const { data, error } = await createServiceRoleClient().rpc('misk_bank_unmatch', {
    p_tx: tx.id,
    p_company: tx.company_id,
    p_block: false,
  })
  // Błąd bazy to nie „brak powiązań”: inaczej operacja wróciłaby do „nowych” z zapłatami na fakturach (test)
  if (error) throw new Error(error.message)
  return Number(data) > 0
}
