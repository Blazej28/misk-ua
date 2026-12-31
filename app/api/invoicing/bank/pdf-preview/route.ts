import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { checkPdf, parsePdfStatement, PdfUserError, PDF_MAX_BYTES } from '@/lib/bank/pdf'
import { AiBudgetExceededError } from '@/lib/ai/budget'
import { accountKey, fileHash, findExisting, previousUpload } from '@/lib/bank/dedupe'
import { checkDates, dateWarnings, periodFromFileName } from '@/lib/bank/dates'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

/**
 * POST /api/invoicing/bank/pdf-preview (multipart: file, company_id, bank_account_id?)
 * Odczytuje operacje z wyciągu PDF i zwraca je do podglądu. Niczego nie zapisuje w bazie;
 * zapis następuje dopiero po zatwierdzeniu w /api/invoicing/bank/import (JSON).
 * Operacje, które już są w bazie (ten sam rachunek, data, kwota, waluta i zgodny opis — lib/bank/dedupe.ts), mają duplicate=true.
 */
export async function POST(request: NextRequest) {
  const form = await request.formData().catch(() => null)
  if (!form) return NextResponse.json({ error: 'Wyślij plik PDF' }, { status: 400 })
  const companyId = String(form.get('company_id') ?? '')
  const g = await guardCompany(companyId, 'bank', undefined, undefined, false)
  if (g.error) return g.error
  const file = form.get('file')
  if (!(file instanceof File)) return apiError(400, 'file_missing')
  if (file.size > PDF_MAX_BYTES) return NextResponse.json({ error: 'PDF jest za duży (maks. 4 MB)' }, { status: 400 })

  const buf = new Uint8Array(await file.arrayBuffer())
  const invalid = checkPdf(buf, { forStatement: true })
  if (invalid) return NextResponse.json({ error: invalid }, { status: 400 })

  try {
    const parsed = await parsePdfStatement(buf, { companyId })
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
    const { data: accounts } = await supabase
      .from('company_bank_accounts')
      .select('id, account_number')
      .eq('company_id', companyId)
    const acc = accountKey(preview.account, (accounts ?? []).find(a => a.id === selected)?.account_number)
    const hash = fileHash(buf)
    const before = await previousUpload(supabase, companyId, hash)
    // Parowanie z zapisanymi operacjami: ta sama grupa (z rozróżnieniem po opisie i numerze referencyjnym), pomyłki odczytu daty
    // i daty przesunięte o kilka dni między historią rachunku a wyciągiem (lib/bank/dedupe.ts)
    const found = await findExisting(supabase, companyId, acc, preview.transactions, {
      near: preview.source === 'history' ? 'all' : 'history',
      misread: preview.source !== 'history',
      coverage: true,
    }).catch(() => ({ dup: new Set<number>(), otherDate: new Set<number>(), covered: undefined }))
    const covered = found.covered?.size ?? 0
    const similar = found.otherDate
    // Identyczny plik był już wgrany: wszystko z niego jest w systemie (różnice to tylko pomyłki ponownego odczytu)
    const transactions = preview.transactions.map((t, i) => ({ ...t, duplicate: !!before || found.dup.has(i) }))
    const dup = transactions.filter(t => t.duplicate).length
    const warnings = [
      ...(before
        ? [`Ten plik był już wgrany ${before} — wszystkie operacje są odznaczone, żeby nie zapisać ich drugi raz.`]
        : []),
      ...(!before && dup
        ? [
            `${dup} z ${transactions.length} operacji już jest w systemie — są odznaczone i nie zostaną zapisane drugi raz.`,
          ]
        : []),
      ...(!before && covered
        ? [
            `${covered} operacji jest z okresu, który połączenie z bankiem już pobrało w całości (od dnia po saldzie otwarcia) — są odznaczone, żeby saldo zgadzało się z bankiem.`,
          ]
        : []),
      ...(!before && similar.size
        ? [
            `${similar.size} z nich jest w systemie z inną datą (np. z historii rachunku albo pomyłka odczytu daty) — też są odznaczone.`,
          ]
        : []),
      ...dateWarnings(dates, period),
      ...preview.warnings,
    ]
    return NextResponse.json({
      ...preview,
      transactions,
      warnings,
      duplicates: dup,
      file_hash: hash,
      file_name: file.name.slice(0, 200),
    })
  } catch (e) {
    if (e instanceof PdfUserError) return NextResponse.json({ error: safeErrorText(e?.message) }, { status: 422 })
    if (e instanceof AiBudgetExceededError) return NextResponse.json({ error: e.message }, { status: 429 })
    console.error('[bank pdf-preview]', (e as Error).message)
    return NextResponse.json(
      { error: 'Nie udało się odczytać PDF. Spróbuj ponownie albo wgraj wyciąg w MT940/CSV.' },
      { status: 502 },
    )
  }
}
