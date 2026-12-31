import { readChecked } from '@/lib/supabase/checked'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { txRpc } from '@/lib/supabase/tx-rpc'
import { round2 } from '@/lib/utils'
import { addPaid } from './purchase'

/**
 * Faktury korygujące „in minus” od dostawców (KOR, ujemne brutto) zmniejszają kwotę do zapłaty faktury korygowanej.
 * Korekta do zera (np. anulowanie i wystawienie nowej faktury) rozlicza fakturę w całości — nie wisi już „do zapłaty”,
 * a przelew za nową fakturę nie szuka starej. Rozliczoną korektę oznaczamy jako zapłaconą, żeby nie liczyć jej drugi raz.
 */

export interface CorrectionRef {
  number: string | null
  ksef: string | null
}

/** Numer faktury korygowanej z XML FA (NrFaKorygowanej / NrKSeFFaKorygowanej). */
export function correctedRef(xml: string | null | undefined): CorrectionRef | null {
  if (!xml) return null
  const pick = (tag: string) =>
    xml.match(new RegExp(`<(?:\\w+:)?${tag}>\\s*([^<]+?)\\s*</(?:\\w+:)?${tag}>`))?.[1] ?? null
  const number = pick('NrFaKorygowanej')
  const ksef = pick('NrKSeFFaKorygowanej')
  return number || ksef ? { number, ksef } : null
}

/** O ile zmniejszyć kwotę do zapłaty faktury korygowanej (null = nic do zrobienia). */
export function correctionDelta(
  original: { gross: number; paid_amount: number },
  correctionGross: number,
): number | null {
  if (!(correctionGross < 0) || !(original.gross > 0)) return null
  const remaining = round2(Math.max(0, original.gross - original.paid_amount))
  if (remaining <= 0.005) return null
  return round2(Math.min(remaining, Math.abs(correctionGross)))
}

export async function settlePurchaseCorrections(companyId: string): Promise<number> {
  const supabase = createServiceRoleClient()
  const { data: corrections, error } = await supabase
    .from('ksef_imported_invoices')
    .select('id, seller_nip, gross_amount, issue_date, xml_content, payment_status')
    .eq('company_id', companyId)
    .eq('subject_type', 'Subject2')
    .lt('gross_amount', 0)
    .neq('payment_status', 'paid')
    .not('xml_content', 'is', null)
    .limit(500)
  if (error) throw new Error(error.message)
  let settled = 0
  for (const c of corrections ?? []) {
    const ref = correctedRef(c.xml_content as string)
    if (!ref || !c.seller_nip) continue
    let q = supabase
      .from('ksef_imported_invoices')
      .select('id, gross_amount, paid_amount')
      .eq('company_id', companyId)
      .eq('subject_type', 'Subject2')
      .eq('seller_nip', c.seller_nip as string)
      .gt('gross_amount', 0)
      .in('payment_status', ['unpaid', 'partial', 'transfer_ordered'])
    q = ref.ksef ? q.eq('ksef_number', ref.ksef) : q.eq('invoice_number', ref.number!)
    let { data: orig } = await readChecked(q.limit(1).maybeSingle())
    if (!orig && ref.ksef && ref.number) {
      ;({ data: orig } = await readChecked(
        supabase
          .from('ksef_imported_invoices')
          .select('id, gross_amount, paid_amount')
          .eq('company_id', companyId)
          .eq('subject_type', 'Subject2')
          .eq('seller_nip', c.seller_nip as string)
          .eq('invoice_number', ref.number)
          .gt('gross_amount', 0)
          .in('payment_status', ['unpaid', 'partial', 'transfer_ordered'])
          .limit(1)
          .maybeSingle(),
      ))
    }
    if (!orig) continue
    const gross = Number(orig.gross_amount)
    const paid = Number(orig.paid_amount ?? 0)
    const delta = correctionDelta({ gross, paid_amount: paid }, Number(c.gross_amount))
    if (delta === null) continue
    // Korekta i kwota faktury w jednej transakcji; false = właśnie rozliczył ją ktoś inny
    const saved = await txRpc<boolean>('misk_settle_purchase_correction', {
      p_company: companyId,
      p_correction: c.id,
      p_original: orig.id,
      p_expected_status: c.payment_status,
      p_delta: delta,
      p_date: c.issue_date,
    })
    if (saved.error) throw new Error(saved.error.message)
    if (!saved.missing) {
      if (saved.data) settled++
      continue
    }
    // Baza bez migracji 540:
    // Najpierw zajmujemy korektę (warunkowo): dwa równoległe pobrania z KSeF albo przerwanie w połowie odejmowały
    // tę samą korektę dwa razy. Potem kwota faktury przez addPaid – równoczesna zapłata z banku nie ginie (AR1-N05).
    const { data: claimed, error: claimErr } = await supabase
      .from('ksef_imported_invoices')
      .update({ payment_status: 'paid', paid_at: c.issue_date, updated_at: new Date().toISOString() })
      .eq('id', c.id)
      .eq('payment_status', c.payment_status as string)
      .select('id')
    if (claimErr) throw new Error(claimErr.message)
    if (!claimed?.length) continue
    try {
      await addPaid(orig.id as string, delta, c.issue_date as string)
    } catch (e) {
      // Korekta wraca do rozliczenia przy następnym pobraniu
      await supabase
        .from('ksef_imported_invoices')
        .update({ payment_status: c.payment_status, paid_at: null })
        .eq('id', c.id)
      throw e
    }
    settled++
  }
  return settled
}
