import { NextRequest, NextResponse } from 'next/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { checkPdf, parsePdfStatement, PdfUserError, PDF_MAX_BYTES } from '@/lib/bank/pdf'
import { accountKey, assignKeys, existingKeys, fileHash, nearDuplicates, previousUpload, similarExisting } from '@/lib/bank/dedupe'
import { checkDates, dateWarnings, periodFromFileName } from '@/lib/bank/dates'
import { createServiceRoleClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

/**
 * POST /api/invoicing/bank/pdf-preview (multipart: file, company_id, bank_account_id?)
 * Odczytuje operacje z wyciągu PDF i zwraca je do podglądu. Niczego nie zapisuje w bazie;
 * zapis następuje dopiero po zatwierdzeniu w /api/invoicing/bank/import (JSON).
 * Operacje, które już są w bazie (ten sam rachunek, data, kwota, waluta), mają duplicate=true.
 */
export async function POST(request: NextRequest) {
  const form = await request.formData().catch(() => null)
  if (!form) return NextResponse.json({ error: 'Wyślij plik PDF' }, { status: 400 })
  const companyId = String(form.get('company_id') ?? '')
  const g = await guardCompany(companyId, 'finance')
  if (g.error) return g.error
  const file = form.get('file')
  if (!(file instanceof File)) return NextResponse.json({ error: 'Brak pliku' }, { status: 400 })
  if (file.size > PDF_MAX_BYTES) return NextResponse.json({ error: 'PDF jest za duży (maks. 4 MB)' }, { status: 400 })

  const buf = new Uint8Array(await file.arrayBuffer())
  const invalid = checkPdf(buf, { forStatement: true })
  if (invalid) return NextResponse.json({ error: invalid }, { status: 400 })

  try {
    const parsed = await parsePdfStatement(buf)
    if (!parsed.transactions.length) {
      return NextResponse.json({ error: parsed.warnings[0] ?? 'W PDF nie znaleziono operacji' }, { status: 422 })
    }
    // Daty spoza okresu wyciągu (zły rok, zamieniony dzień z miesiącem) — poprawa albo „do weryfikacji”
    const period = parsed.period ?? periodFromFileName(file.name)
    const dates = checkDates(parsed.transactions, period)
    const preview = { ...parsed, period, transactions: dates.transactions }
    // Ten sam rachunek co przy zapisie: z wyciągu, a gdy go nie ma — wybrany rachunek firmy
    const supabase = createServiceRoleClient()
    const selected = String(form.get('bank_account_id') ?? '')
    const { data: accounts } = await supabase.from('company_bank_accounts').select('id, account_number').eq('company_id', companyId)
    const acc = accountKey(preview.account, (accounts ?? []).find(a => a.id === selected)?.account_number)
    const keys = assignKeys(acc, preview.transactions)
    const have = await existingKeys(supabase, companyId, keys).catch(() => new Set<string>())
    const hash = fileHash(buf)
    const before = await previousUpload(supabase, companyId, hash)
    // Ta sama operacja zapisana wcześniej z inną datą (pomyłka odczytu roku albo dnia/miesiąca)
    const similar = await similarExisting(supabase, companyId, acc, preview.transactions, have, keys).catch(() => new Set<number>())
    // Ta sama operacja z historii rachunku i z wyciągu z datą przesuniętą o kilka dni (data operacji / waluty)
    const near = await nearDuplicates(supabase, companyId, acc, preview.transactions, keys, have, { onlyHistory: preview.source !== 'history' }).catch(
      () => new Set<number>(),
    )
    for (const i of near) similar.add(i)
    // Identyczny plik był już wgrany: wszystko z niego jest w systemie (różnice to tylko pomyłki ponownego odczytu)
    const transactions = preview.transactions.map((t, i) => ({ ...t, duplicate: !!before || have.has(keys[i]) || similar.has(i) }))
    const dup = transactions.filter(t => t.duplicate).length
    const warnings = [
      ...(before ? [`Ten plik był już wgrany ${before} — wszystkie operacje są odznaczone, żeby nie zapisać ich drugi raz.`] : []),
      ...(!before && dup ? [`${dup} z ${transactions.length} operacji już jest w systemie — są odznaczone i nie zostaną zapisane drugi raz.`] : []),
      ...(!before && similar.size ? [`${similar.size} z nich jest w systemie z inną datą (np. z historii rachunku albo pomyłka odczytu daty) — też są odznaczone.`] : []),
      ...dateWarnings(dates, period),
      ...preview.warnings,
    ]
    return NextResponse.json({ ...preview, transactions, warnings, duplicates: dup, file_hash: hash, file_name: file.name.slice(0, 200) })
  } catch (e) {
    if (e instanceof PdfUserError) return NextResponse.json({ error: e.message }, { status: 422 })
    console.error('[bank pdf-preview]', (e as Error).message)
    return NextResponse.json({ error: 'Nie udało się odczytać PDF. Spróbuj ponownie albo wgraj wyciąg w MT940/CSV.' }, { status: 502 })
  }
}
