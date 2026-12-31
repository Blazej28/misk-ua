import { hasCompanyCodeLength } from '@/lib/country/ua/ids'
import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { decodeStatement, parseStatement } from '@/lib/bank/parse'
import { sanitizeTx, HISTORY_MAX_TX } from '@/lib/bank/pdf'
import { saveStatement } from '@/lib/bank/save'
import { accountKey, fileHash, findExisting, groupKey, previousUpload } from '@/lib/bank/dedupe'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { accountId, prettyAccount } from '@/lib/bank/accounts'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * POST /api/invoicing/bank/import
 *  - multipart: file, company_id, bank_account_id?, auto=1 — wgranie wyciągu MT940 / camt.053 / CSV,
 *  - JSON: { company_id, bank_account_id?, file_name, file_hash?, account?, transactions[], exclude?: number[], auto? }
 *    — zatwierdzenie podglądu wyciągu PDF. transactions to cała lista z podglądu (także odznaczone wiersze),
 *    a exclude to indeksy odznaczonych — dzięki temu klucze duplikatów są takie same jak w podglądzie.
 * Operacje, które już są w bazie, są pomijane — patrz lib/bank/dedupe.ts (findExisting).
 */
export async function POST(request: NextRequest) {
  if ((request.headers.get('content-type') ?? '').includes('application/json')) return importConfirmedPdf(request)

  const form = await request.formData().catch(() => null)
  if (!form) return NextResponse.json({ error: 'Wyślij plik wyciągu' }, { status: 400 })
  const companyId = String(form.get('company_id') ?? '')
  const g = await guardCompany(companyId, 'bank', undefined, undefined, true)
  if (g.error) return g.error
  const file = form.get('file')
  if (!(file instanceof File)) return apiError(400, 'file_missing')
  if (file.size > 5 * 1024 * 1024)
    return NextResponse.json({ error: 'Plik jest za duży (maks. 5 MB)' }, { status: 400 })

  const buf = new Uint8Array(await file.arrayBuffer())
  if (new TextDecoder('latin1').decode(buf.subarray(0, 1024)).includes('%PDF-')) {
    return NextResponse.json(
      { error: 'Wyciąg PDF wgraj przez podgląd (przeciągnij go na stronie Wyciągi bankowe).' },
      { status: 400 },
    )
  }
  const parsed = parseStatement(decodeStatement(buf))
  if (!parsed.transactions.length) {
    return NextResponse.json({ error: parsed.warnings[0] ?? 'W pliku nie znaleziono operacji' }, { status: 400 })
  }
  const hash = fileHash(buf)
  const supabase = createServiceRoleClient()
  // Wyciąg innej firmy: NIP posiadacza z nagłówka pliku inny niż NIP firmy → odrzucamy (nic nie zapisujemy)
  const { data: company } = await supabase.from('companies').select('nip').eq('id', companyId).maybeSingle()
  const ownNip = String(company?.nip ?? '').replace(/\D/g, '')
  if (parsed.ownerNip && hasCompanyCodeLength(ownNip) && parsed.ownerNip !== ownNip) {
    return NextResponse.json(
      {
        error: `Ten wyciąg należy do innej firmy (NIP ${parsed.ownerNip} w pliku, a ta firma ma NIP ${ownNip}). Nic nie zapisano – przełącz się na właściwą firmę albo wgraj właściwy plik.`,
      },
      { status: 400 },
    )
  }
  const before = await previousUpload(supabase, companyId, hash)
  // Operacje zapisane wcześniej z historii rachunku (zestawienia) mogą mieć w wyciągu datę przesuniętą o kilka dni —
  // takich nie zapisujemy drugi raz
  const bankAccountId = String(form.get('bank_account_id') ?? '') || null
  const { data: accounts } = await supabase
    .from('company_bank_accounts')
    .select('id, account_number')
    .eq('company_id', companyId)
  // Rachunek z pliku, którego firma nie ma: zwykle wyciąg innej firmy. Pytamy, zanim dopiszemy go do rachunków firmy.
  const fileAcc = accountId(parsed.account)
  if (
    fileAcc &&
    (accounts ?? []).length &&
    !(accounts ?? []).some(a => accountId(a.account_number) === fileAcc) &&
    form.get('confirm_account') !== '1'
  ) {
    return NextResponse.json(
      {
        error: `Rachunek ${prettyAccount(fileAcc)} z tego pliku nie jest rachunkiem tej firmy. Jeśli to wyciąg innej firmy, nie wgrywaj go tutaj. Jeśli to nowy rachunek tej firmy, potwierdź – dopiszemy go do rachunków firmy.`,
        needs_confirm: true,
        account: fileAcc,
      },
      { status: 409 },
    )
  }
  const acc = accountKey(parsed.account, (accounts ?? []).find(a => a.id === bankAccountId)?.account_number)
  const found = await findExisting(supabase, companyId, acc, parsed.transactions, {
    near: 'history',
    misread: false,
    coverage: true,
  })
  if (found.dup.size === parsed.transactions.length) {
    return NextResponse.json({ error: 'Wszystkie operacje z tego wyciągu są już zapisane.' }, { status: 400 })
  }
  const fromHistory = found.otherDate
  const r = await saveStatement({
    companyId,
    userId: g.user.id,
    fileName: file.name,
    format: parsed.format,
    account: parsed.account,
    bankAccountId,
    transactions: parsed.transactions,
    exclude: found.dup,
    keys: found.keys,
    auto: form.get('auto') !== '0',
    fileHash: hash,
  })
  if (r.error !== undefined) return dbError(r.error)
  const again = [
    ...(before ? [`Ten sam plik był już wgrany ${before}. Operacje, które już były, pominięto.`] : []),
    ...(found.dup.size
      ? [
          `${found.dup.size} operacji już było w systemie — pominięto je${fromHistory.size ? ` (${fromHistory.size} z nich z inną datą, np. z historii rachunku)` : ''}${found.covered?.size ? `; ${found.covered.size} z okresu pobranego już przez połączenie z bankiem` : ''}.`,
        ]
      : []),
  ]
  const warnings = [...again, ...parsed.warnings, ...((r.result.warnings as string[]) ?? [])].slice(0, 10)
  return NextResponse.json({ ...r.result, warnings })
}

async function importConfirmedPdf(request: NextRequest) {
  const body = await request.json().catch(() => null)
  const companyId = typeof body?.company_id === 'string' ? body.company_id : ''
  const g = await guardCompany(companyId, 'bank', undefined, undefined, true)
  if (g.error) return g.error
  if (!Array.isArray(body.transactions) || !body.transactions.length) {
    return NextResponse.json({ error: 'Brak operacji do zapisania' }, { status: 400 })
  }
  // Podgląd PDF (historia rachunku PKO) może mieć kilka tysięcy operacji
  if (body.transactions.length > HISTORY_MAX_TX) {
    return NextResponse.json(
      { error: `Забагато операцій за раз (макс. ${HISTORY_MAX_TX}). Розділіть файл на коротші періоди.` },
      { status: 400 },
    )
  }
  // Każdy wiersz osobno, żeby indeksy „exclude” wskazywały te same operacje co w podglądzie
  const excludeIn = new Set<number>(
    Array.isArray(body.exclude) ? body.exclude.filter((n: unknown) => Number.isInteger(n)) : [],
  )
  const transactions: ReturnType<typeof sanitizeTx>['transactions'] = []
  const exclude = new Set<number>()
  let skipped = 0
  ;(body.transactions as unknown[]).forEach((row, i) => {
    const t = sanitizeTx([row]).transactions[0]
    if (!t) {
      if (!excludeIn.has(i)) skipped++
      return
    }
    if (excludeIn.has(i)) exclude.add(transactions.length)
    transactions.push(t)
  })
  if (transactions.length === exclude.size)
    return NextResponse.json({ error: 'Żadna zaznaczona operacja nie ma poprawnej daty i kwoty' }, { status: 400 })
  const hash = typeof body.file_hash === 'string' && /^[0-9a-f]{64}$/.test(body.file_hash) ? body.file_hash : null
  // Klucze jak w podglądzie: zaznaczone operacje bez pary dostają wolny numer w grupie. Zaznaczona ręcznie operacja,
  // którą podgląd uznał za zapisaną, też dostaje nowy klucz — zaznaczenie oznacza, że to osobna operacja.
  const supabase = createServiceRoleClient()
  const { data: accounts } = await supabase
    .from('company_bank_accounts')
    .select('id, account_number')
    .eq('company_id', companyId)
  const selected = typeof body.bank_account_id === 'string' ? body.bank_account_id : ''
  const acc = accountKey(
    typeof body.account === 'string' ? body.account : null,
    (accounts ?? []).find(a => a.id === selected)?.account_number,
  )
  const found = await findExisting(supabase, companyId, acc, transactions, {
    near: body.source === 'history' ? 'all' : 'history',
    misread: body.source !== 'history',
    coverage: true,
  }).catch(() => null)
  const keys = found ? freshKeysForForced(acc, transactions, found, exclude) : undefined
  const r = await saveStatement({
    companyId,
    userId: g.user.id,
    fileName: typeof body.file_name === 'string' ? body.file_name : 'wyciag.pdf',
    format: body.source === 'history' ? 'history' : 'pdf',
    account: typeof body.account === 'string' ? body.account : null,
    bankAccountId: typeof body.bank_account_id === 'string' && body.bank_account_id ? body.bank_account_id : null,
    transactions,
    exclude,
    keys,
    auto: body.auto !== false,
    fileHash: hash,
  })
  if (r.error !== undefined) return dbError(r.error)
  const warnings = [
    ...(skipped ? [`Pominięto ${skipped} niepoprawnych wierszy`] : []),
    ...((r.result.warnings as string[]) ?? []),
  ].slice(0, 10)
  return NextResponse.json({ ...r.result, warnings })
}

/** Zaznaczone operacje, które mają parę w bazie, dostają kolejny wolny numer w grupie zamiast klucza zapisanej operacji. */
function freshKeysForForced(
  acc: string,
  txs: { booking_date: string; amount: number; currency: string }[],
  found: { dup: Set<number>; keys: string[] },
  exclude: Set<number>,
) {
  const keys = [...found.keys]
  const taken = new Set(keys)
  txs.forEach((t, i) => {
    if (exclude.has(i) || !found.dup.has(i)) return
    const g = groupKey(acc, t)
    let n = 1
    while (taken.has(`${g}#${n}`)) n++
    keys[i] = `${g}#${n}`
    taken.add(keys[i])
  })
  return keys
}
