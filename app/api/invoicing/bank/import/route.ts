import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { decodeStatement, dedupeKey, parseStatement } from '@/lib/bank/parse'
import { applyMatch, autoPick, openInvoices, type BankTx } from '@/lib/bank/matching'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** POST /api/invoicing/bank/import (multipart: file, company_id, bank_account_id?, auto=1) — wgranie wyciągu. */
export async function POST(request: NextRequest) {
  const form = await request.formData().catch(() => null)
  if (!form) return NextResponse.json({ error: 'Wyślij plik wyciągu' }, { status: 400 })
  const companyId = String(form.get('company_id') ?? '')
  const g = await guardCompany(companyId)
  if (g.error) return g.error
  const file = form.get('file')
  if (!(file instanceof File)) return NextResponse.json({ error: 'Brak pliku' }, { status: 400 })
  if (file.size > 5 * 1024 * 1024) return NextResponse.json({ error: 'Plik jest za duży (maks. 5 MB)' }, { status: 400 })
  const supabase = createServiceRoleClient()

  const parsed = parseStatement(decodeStatement(new Uint8Array(await file.arrayBuffer())))
  if (!parsed.transactions.length) {
    return NextResponse.json({ error: parsed.warnings[0] ?? 'W pliku nie znaleziono operacji' }, { status: 400 })
  }

  // Konto: wybrane albo rozpoznane po numerze z wyciągu
  let accountId = String(form.get('bank_account_id') ?? '') || null
  const { data: accounts } = await supabase.from('company_bank_accounts').select('id, account_number').eq('company_id', companyId)
  if (accountId && !(accounts ?? []).some(a => a.id === accountId)) accountId = null
  if (parsed.account) {
    const digits = parsed.account.replace(/\D/g, '').slice(-26)
    const hit = (accounts ?? []).find(a => (a.account_number ?? '').replace(/\D/g, '').slice(-26) === digits)
    if (hit) accountId = hit.id
  }

  const dates = parsed.transactions.map(t => t.booking_date).sort()
  const { data: imp, error: impErr } = await supabase
    .from('bank_imports')
    .insert({
      company_id: companyId,
      bank_account_id: accountId,
      file_name: file.name.slice(0, 200),
      format: parsed.format,
      date_from: dates[0],
      date_to: dates[dates.length - 1],
      total_count: parsed.transactions.length,
      created_by: g.user.id,
    })
    .select('id')
    .single()
  if (impErr) return dbError(impErr.message)

  // Duplikaty w obrębie pliku (identyczne operacje tego samego dnia) dostają kolejny numer
  const seen = new Map<string, number>()
  const rows = parsed.transactions.map(t => {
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
  if (error) return dbError(error.message)

  let matched = 0
  const errors: string[] = []
  if (form.get('auto') !== '0') {
    let invoices = await openInvoices(companyId)
    for (const raw of (inserted ?? []) as BankTx[]) {
      const tx = { ...raw, amount: Number(raw.amount), matched_amount: Number(raw.matched_amount) }
      if (tx.amount <= 0) continue
      const pick = autoPick(tx, invoices)
      if (!pick) continue
      try {
        await applyMatch(tx, pick, g.user.id)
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
  return NextResponse.json({
    format: parsed.format,
    total: parsed.transactions.length,
    new: newCount,
    duplicates: parsed.transactions.length - newCount,
    incoming: (inserted ?? []).filter(t => Number(t.amount) > 0).length,
    matched,
    account_id: accountId,
    warnings: [...parsed.warnings, ...errors].slice(0, 10),
  })
}
