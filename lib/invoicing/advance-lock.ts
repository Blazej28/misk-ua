import { createServiceRoleClient } from '@/lib/supabase/server'
import { allRows } from '@/lib/supabase/fetch-all'
import { safeErrorText } from '@/lib/security/safe-error'
import { manualRevenueDates } from '@/lib/closing/revenue-window'
import { advanceStates } from './advance-corrections'

/** Jedna zaliczka może być odliczona tylko w jednej fakturze końcowej. */

const TRIES = 40
const WAIT_MS = 250
const STALE_MS = 2 * 60_000

/** Zaliczki odliczone już w innych wystawionych fakturach końcowych firmy: id zaliczki → numer faktury końcowej. */
export async function settledAdvances(companyId: string, exceptId?: string | null): Promise<Map<string, string>> {
  const { data, error } = await allRows(
    createServiceRoleClient()
      .from('sales_invoices')
      .select('id, number, advance_invoices')
      .eq('company_id', companyId)
      .eq('kind', 'ROZ')
      .eq('status', 'issued'),
  )
  if (error) throw new Error(error.message)
  const out = new Map<string, string>()
  for (const f of data ?? []) {
    if (f.id === exceptId) continue
    for (const a of (f.advance_invoices ?? []) as { id: string }[]) out.set(a.id, (f.number as string) || 'bez numeru')
  }
  return out
}

export function alreadySettledError(ids: string[], settled: Map<string, string>): string | null {
  const id = ids.find(x => settled.has(x))
  return id
    ? `Ta zaliczka jest już rozliczona fakturą końcową ${settled.get(id)}. Wybierz inną zaliczkę albo wystaw zwykłą fakturę.`
    : null
}

/** Zaliczki odliczonej w fakturze końcowej nie koryguje się osobno – zmianę wykazuje korekta faktury końcowej. */
export function settledCorrectionError(id: string, settled: Map<string, string>): string | null {
  return settled.has(id)
    ? `Ta zaliczka jest rozliczona fakturą końcową ${settled.get(id)}. Wystaw korektę faktury końcowej.`
    : null
}

/**
 * Wystawienie faktury końcowej i korekty zaliczki z blokadą jej zaliczek (znacznik issuing_at na fakturze zaliczkowej, warunkowy UPDATE
 * w bazie): z dwóch równoległych faktur końcowych na tę samą zaliczkę druga widzi pierwszą i dostaje odmowę.
 */
export async function issueWithAdvances<T>(invoiceId: string, run: () => Promise<T>): Promise<T | { error: string }> {
  const supabase = createServiceRoleClient()
  const { data: inv, error } = await supabase
    .from('sales_invoices')
    .select('kind, company_id, advance_invoices, corrected_invoice_id, advance_amount, gross_total')
    .eq('id', invoiceId)
    .maybeSingle()
  if (error) return { error: safeErrorText(error.message) }
  const correction = inv?.kind === 'KOR_ZAL'
  if (inv?.kind !== 'ROZ' && !(correction && inv?.corrected_invoice_id)) return run()
  // Stała kolejność: dwie faktury z tymi samymi zaliczkami nie zablokują się nawzajem
  const refs = (inv.advance_invoices ?? []) as { id: string; gross_total?: number | string | null }[]
  const ids = correction ? [String(inv.corrected_invoice_id)] : [...new Set(refs.map(a => a.id))].sort()
  const held: string[] = []
  try {
    for (const id of ids) {
      const r = await claim(id)
      if (r) return { error: r }
      held.push(id)
    }
    const settled = await settledAdvances(String(inv.company_id), invoiceId)
    const busy = correction ? settledCorrectionError(ids[0], settled) : alreadySettledError(ids, settled)
    if (busy) return { error: busy }
    // Przychód z tego zamówienia jest już w dniu wydania towaru – faktura końcowa policzyłaby go drugi raz
    const delivered = new Set((await manualRevenueDates(String(inv.company_id))).map(d => d.key))
    if (!correction && ids.some(id => delivered.has(`sale:${id}`)))
      return {
        error:
          'Przy tej zaliczce jest wpisany dzień wydania towaru, więc zamówienie jest już przychodem. Żeby wystawić fakturę końcową, najpierw kliknij „Usuń dzień” na fakturze zaliczkowej.',
      }
    // Zaliczka anulowana po zapisaniu szkicu nie może już pomniejszyć faktury końcowej
    const { data: rows, error: e } = await supabase
      .from('sales_invoices')
      .select('id, status, gross_total, order_total, vat_breakdown')
      .in('id', ids)
      .limit(ids.length)
    if (e) return { error: safeErrorText(e.message) }
    if ((rows ?? []).length !== ids.length || (rows ?? []).some(r => r.status !== 'issued'))
      return {
        error: correction
          ? 'Korygowana faktura zaliczkowa jest anulowana.'
          : 'Jedna z rozliczanych zaliczek jest anulowana. Otwórz szkic i wybierz zaliczki jeszcze raz.',
      }
    // Korekta zaliczki wystawiona po zapisaniu szkicu zmienia kwotę, od której ten szkic liczono
    const states = await advanceStates(rows ?? [], invoiceId)
    const saved = (id: string) =>
      correction
        ? Number(inv.advance_amount ?? 0) - Number(inv.gross_total ?? 0)
        : Number(refs.find(a => a.id === id)?.gross_total ?? 0)
    if (ids.some(id => Math.abs(states.get(id)!.gross - saved(id)) >= 0.005))
      return {
        error: 'Od zapisania szkicu kwota zaliczki zmieniła się przez inną korektę. Otwórz szkic i zapisz go ponownie.',
      }
    return await run()
  } catch (e) {
    return { error: safeErrorText((e as Error).message) }
  } finally {
    if (held.length) await supabase.from('sales_invoices').update({ issuing_at: null }).in('id', held)
  }
}

/** Blokuje zaliczkę; null = zajęta przez nas, tekst = powód odmowy. */
async function claim(id: string): Promise<string | null> {
  const supabase = createServiceRoleClient()
  for (let i = 0; i < TRIES; i++) {
    const stale = new Date(Date.now() - STALE_MS).toISOString()
    const { data, error } = await supabase
      .from('sales_invoices')
      .update({ issuing_at: new Date().toISOString() })
      .eq('id', id)
      .or(`issuing_at.is.null,issuing_at.lt.${stale}`)
      .select('id, issuing_at')
    if (error) return safeErrorText(error.message)
    if (data?.length) return null
    await new Promise(r => setTimeout(r, WAIT_MS))
  }
  return 'Ta zaliczka jest właśnie rozliczana inną fakturą. Odśwież stronę i spróbuj ponownie.'
}
