import { createServiceRoleClient } from '@/lib/supabase/server'
import { dedupeKey, type ParsedTx } from './parse'
import { applyMatch, autoPick, openInvoices, type BankTx } from './matching'

/** Zapisuje operacje z wyciągu (bez duplikatów) i opcjonalnie dopasowuje wpłaty do faktur. */
export async function saveStatement(opts: {
  companyId: string
  userId: string
  fileName: string
  format: string
  account: string | null
  bankAccountId: string | null
  transactions: ParsedTx[]
  auto: boolean
}): Promise<{ error: string } | { error?: undefined; result: Record<string, unknown> }> {
  const { companyId, transactions } = opts
  const supabase = createServiceRoleClient()

  // Konto: wybrane (tylko z tej firmy) albo rozpoznane po numerze z wyciągu
  let accountId = opts.bankAccountId
  const { data: accounts } = await supabase.from('company_bank_accounts').select('id, account_number').eq('company_id', companyId)
  if (accountId && !(accounts ?? []).some(a => a.id === accountId)) accountId = null
  if (opts.account) {
    const digits = opts.account.replace(/\D/g, '').slice(-26)
    const hit = digits.length >= 10 ? (accounts ?? []).find(a => (a.account_number ?? '').replace(/\D/g, '').slice(-26) === digits) : undefined
    if (hit) accountId = hit.id
  }

  const dates = transactions.map(t => t.booking_date).sort()
  const { data: imp, error: impErr } = await supabase
    .from('bank_imports')
    .insert({
      company_id: companyId,
      bank_account_id: accountId,
      file_name: opts.fileName.slice(0, 200),
      format: opts.format,
      date_from: dates[0],
      date_to: dates[dates.length - 1],
      total_count: transactions.length,
      created_by: opts.userId,
    })
    .select('id')
    .single()
  if (impErr) return { error: impErr.message }

  // Duplikaty w obrębie pliku (identyczne operacje tego samego dnia) dostają kolejny numer
  const seen = new Map<string, number>()
  const rows = transactions.map(t => {
    let key = dedupeKey(t, accountId)
    const n = (seen.get(key) ?? 0) + 1
    seen.set(key, n)
    if (n > 1) key += `#${n}`
    return {
      company_id: companyId,
      import_id: imp.id,
      bank_account_id: accountId,
      booking_date: t.booking_date,
      amount: t.amount,
      currency: t.currency,
      counterparty_name: t.counterparty_name?.slice(0, 300) ?? null,
      counterparty_account: t.counterparty_account?.slice(0, 40) ?? null,
      title: t.title?.slice(0, 1000) ?? null,
      bank_ref: t.bank_ref?.slice(0, 100) ?? null,
      dedupe_key: key,
    }
  })
  const { data: inserted, error } = await supabase
    .from('bank_transactions')
    .upsert(rows, { onConflict: 'company_id,dedupe_key', ignoreDuplicates: true })
    .select('id, company_id, booking_date, amount, currency, counterparty_name, counterparty_account, title, status, matched_amount')
  if (error) return { error: error.message }

  let matched = 0
  const errors: string[] = []
  if (opts.auto) {
    let invoices = await openInvoices(companyId)
    for (const raw of (inserted ?? []) as BankTx[]) {
      const tx = { ...raw, amount: Number(raw.amount), matched_amount: Number(raw.matched_amount) }
      if (tx.amount <= 0) continue
      const pick = autoPick(tx, invoices)
      if (!pick) continue
      try {
        await applyMatch(tx, pick, opts.userId)
        matched++
        // Zaktualizuj lokalnie zapłacone kwoty, żeby kolejna wpłata nie trafiła na tę samą fakturę
        invoices = invoices.map(inv => {
          const p = pick.find(x => x.source === inv.source && x.id === inv.id)
          return p ? { ...inv, paid_amount: inv.paid_amount + p.amount } : inv
        })
      } catch (e) {
        errors.push((e as Error).message)
      }
    }
  }
  const newCount = inserted?.length ?? 0
  await supabase.from('bank_imports').update({ new_count: newCount, matched_count: matched }).eq('id', imp.id)
  return {
    result: {
      format: opts.format,
      total: transactions.length,
      new: newCount,
      duplicates: transactions.length - newCount,
      incoming: (inserted ?? []).filter(t => Number(t.amount) > 0).length,
      matched,
      account_id: accountId,
      warnings: errors,
    },
  }
}
