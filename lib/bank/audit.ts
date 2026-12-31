import { readChecked } from '@/lib/supabase/checked'
import { createServiceRoleClient } from '@/lib/supabase/server'
import type { BankTx } from './matching'
import { undoPurchaseMatch } from './purchase'
import { detectTopUps, settleCompanyPrepaid } from './prepaid'
import { looksLikeTopUp } from './prepaid-core'
import { T, TAX_LIKE, TAX_PAYEE, TOPUP_LIKE, wrongLink } from './audit-core'
import { round2 } from '@/lib/utils'
import { allRows } from '@/lib/supabase/fetch-all'

/**
 * Codzienny przegląd wyciągów („strażnik”): łapie i sam poprawia błędy dopasowań, których użytkownik nie powinien szukać ręcznie.
 *  1. Zasilenie konta u dostawcy (tytuł „ZASILENIE”, „doładowanie”, „przedpłata”…) połączone automatycznie z fakturą INNEGO dostawcy
 *     (np. zasilenie ORLEN FLOTA → faktura OLIFAMO o tej samej kwocie) → odpięte i rozpoznane jako zasilenie przedpłaty.
 *  2. Przelew do urzędu skarbowego / ZUS połączony automatycznie z fakturą zakupową (np. CIT-8 190 zł → faktura Orlenu) → odpięty.
 *  3. Zasilenia bez konta przedpłatowego → konto zakłada się samo (dostawca z faktur zakupowych), faktury schodzą z salda.
 *  4. Kwota rozliczona na operacji inna niż suma zapisanych wpłat (przerwane dopasowanie) → tylko zgłoszenie, raz na 30 dni.
 * Poprawia tylko dopasowania zrobione automatycznie (źródło bank_file / bank_api); ręczne tylko zgłasza.
 * Każda poprawka i zgłoszenie trafia do dziennika /nimda/bledy (user_error_events, źródło „audit”).
 */

interface Row extends BankTx {
  prepaid_account_id?: string | null
}

const TX_COLS =
  'id, company_id, booking_date, amount, currency, counterparty_name, counterparty_account, title, status, matched_amount, prepaid_account_id'
const orIlike = (cols: string[], pats: string[]) => cols.flatMap(c => pats.map(p => `${c}.ilike.${p}`)).join(',')
const label = (t: Row) =>
  `${round2(Math.abs(t.amount))} ${t.currency || ''} z ${t.booking_date} (${t.counterparty_name ?? ''})`
    .replace(/\s+/g, ' ')
    .trim()

async function report(companyId: string, message: string, detail: Record<string, string>) {
  await createServiceRoleClient()
    .from('user_error_events')
    .insert({
      company_id: companyId,
      source: 'audit',
      path: '/invoices/bank',
      message: message.slice(0, 1000),
      detail,
      user_id: null,
      user_name: 'Strażnik wyciągów',
    })
    .then(
      () => null,
      () => null,
    )
}

/** Rozjazdy kwoty rozliczonej i wpłat (misk_bank_match_mismatches, migracja 482). Niczego nie poprawia. */
export async function reportMismatches(): Promise<number> {
  const db = createServiceRoleClient()
  const { data, error } = await db.rpc('misk_bank_match_mismatches').limit(200)
  if (error) throw new Error(error.message)
  const rows = (data ?? []) as {
    company_id: string
    bank_transaction_id: string
    booking_date: string
    amount: number
    currency: string
    matched_amount: number
    payments: number
  }[]
  if (!rows.length) return 0
  const { data: seen, error: seenErr } = await allRows(
    db
      .from('user_error_events')
      .select('detail')
      .eq('source', 'audit')
      .eq('detail->>kind', 'rozjazd')
      .gte('created_at', new Date(Date.now() - 30 * 86_400_000).toISOString()),
  )
  if (seenErr) throw new Error(seenErr.message)
  const known = new Set((seen ?? []).map(r => (r.detail as { tx_id?: string } | null)?.tx_id))
  for (const r of rows) {
    if (known.has(r.bank_transaction_id)) continue
    const money = (n: number) => `${round2(Number(n)).toFixed(2)} ${r.currency}`
    await report(
      r.company_id,
      T.mismatch(
        `${money(Math.abs(Number(r.amount)))} z ${r.booking_date}`,
        money(r.matched_amount),
        money(r.payments),
      ),
      { tx_id: r.bank_transaction_id, kind: 'rozjazd' },
    )
  }
  return rows.length
}

export async function runBankAudit(deadline = Date.now() + 50_000) {
  const supabase = createServiceRoleClient()
  const since = new Date(Date.now() - 730 * 86_400_000).toISOString().slice(0, 10)
  const out = { checked: 0, unlinked: 0, to_review: 0, top_ups: 0, companies: 0, mismatches: 0 }

  // 1–2. Błędne automatyczne dopasowania
  const { data: matched } = await readChecked(
    allRows(
      supabase
        .from('bank_transactions')
        .select(TX_COLS)
        .eq('status', 'matched')
        .lt('amount', 0)
        .is('prepaid_account_id', null)
        .gte('booking_date', since)
        .or(orIlike(['title', 'counterparty_name'], [...TOPUP_LIKE, ...TAX_LIKE])),
    ),
  )
  const cand = ((matched ?? []) as unknown as Row[])
    .map(r => ({ ...r, amount: Number(r.amount), matched_amount: Number(r.matched_amount ?? 0) }))
    .filter(r => looksLikeTopUp(r) || TAX_PAYEE.test(`${r.counterparty_name ?? ''} ${r.title ?? ''}`))
  out.checked = cand.length
  const touched = new Map<string, Row[]>()
  for (let i = 0; i < cand.length && Date.now() < deadline; i += 200) {
    const part = cand.slice(i, i + 200)
    const { data: pays } = await readChecked(
      allRows(
        supabase
          .from('purchase_invoice_payments')
          .select(
            'bank_transaction_id, source, ksef_invoice_id, ksef_imported_invoices(invoice_number, seller_name, seller_nip)',
          )
          .in(
            'bank_transaction_id',
            part.map(t => t.id),
          )
          .neq('source', 'prepaid'),
      ),
    )
    const byTx = new Map<
      string,
      { source: string; number: string; seller_name: string | null; seller_nip: string | null }[]
    >()
    for (const p of pays ?? []) {
      const inv = (
        Array.isArray(p.ksef_imported_invoices) ? p.ksef_imported_invoices[0] : p.ksef_imported_invoices
      ) as { invoice_number?: string; seller_name?: string; seller_nip?: string } | null
      const list = byTx.get(p.bank_transaction_id as string) ?? []
      list.push({
        source: p.source as string,
        number: inv?.invoice_number ?? '?',
        seller_name: inv?.seller_name ?? null,
        seller_nip: inv?.seller_nip ?? null,
      })
      byTx.set(p.bank_transaction_id as string, list)
    }
    for (const tx of part) {
      if (Date.now() > deadline) break
      const links = byTx.get(tx.id)
      if (!links?.length) continue
      const kinds = links.map(l => wrongLink(tx, l))
      const wrong = links.filter((_, k) => kinds[k])
      // Odpinamy tylko, gdy wszystkie faktury tej operacji są błędne (inaczej zostawiamy do sprawdzenia)
      if (!wrong.length) continue
      const tax = kinds.includes('tax')
      if (wrong.length < links.length) {
        out.to_review++
        await report(
          tx.company_id,
          T.manual(label(tx), wrong.map(w => `${w.number} (${w.seller_name ?? ''})`).join(', ')),
          { tx_id: tx.id },
        )
        continue
      }
      const invText = wrong.map(w => `${w.number} (${w.seller_name ?? ''})`).join(', ')
      if (links.some(l => l.source === 'manual')) {
        out.to_review++
        await report(tx.company_id, T.manual(label(tx), invText), { tx_id: tx.id })
        continue
      }
      // Wraca operację do nierozliczonych; osobny zapis po nim kasował rozliczenie zrobione w międzyczasie
      if (!(await undoPurchaseMatch(tx))) continue
      tx.status = 'new'
      tx.matched_amount = 0
      out.unlinked++
      await report(tx.company_id, tax ? T.taxWrong(label(tx), invText) : T.topupWrong(label(tx), invText), {
        tx_id: tx.id,
      })
      if (!tax) touched.set(tx.company_id, [...(touched.get(tx.company_id) ?? []), tx])
    }
  }

  // 3. Zasilenia bez konta przedpłatowego (w tym odpięte wyżej) → konto przedpłatowe samo, faktury z salda
  const { data: open } = await readChecked(
    allRows(
      supabase
        .from('bank_transactions')
        .select(TX_COLS)
        .eq('status', 'new')
        .lt('amount', 0)
        .is('prepaid_account_id', null)
        .gte('booking_date', since)
        .or(orIlike(['title', 'counterparty_name'], TOPUP_LIKE)),
    ),
  )
  for (const r of (open ?? []) as unknown as Row[]) {
    const tx = { ...r, amount: Number(r.amount), matched_amount: Number(r.matched_amount ?? 0) }
    if (!looksLikeTopUp(tx) || tx.matched_amount > 0.005) continue
    const list = touched.get(tx.company_id) ?? []
    if (!list.some(t => t.id === tx.id)) list.push(tx)
    touched.set(tx.company_id, list)
  }
  for (const [companyId, txs] of touched) {
    if (Date.now() > deadline) break
    out.companies++
    try {
      const found = await detectTopUps(companyId, txs, null)
      if (found.size) {
        out.top_ups += found.size
        await settleCompanyPrepaid(companyId, null)
        await report(companyId, T.created(found.size), { tx_ids: [...found].slice(0, 20).join(',') })
      }
    } catch {
      // następna firma
    }
  }
  out.mismatches = await reportMismatches()
  return out
}
