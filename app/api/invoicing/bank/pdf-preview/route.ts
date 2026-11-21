import { NextRequest, NextResponse } from 'next/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { checkPdf, parsePdfStatement, PDF_MAX_BYTES } from '@/lib/bank/pdf'
import { accountKey, assignKeys, existingKeys, fileHash, previousUpload } from '@/lib/bank/dedupe'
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
  const invalid = checkPdf(buf)
  if (invalid) return NextResponse.json({ error: invalid }, { status: 400 })

  try {
    const preview = await parsePdfStatement(buf)
    if (!preview.transactions.length) {
      return NextResponse.json({ error: preview.warnings[0] ?? 'W PDF nie znaleziono operacji' }, { status: 422 })
    }
    // Ten sam rachunek co przy zapisie: z wyciągu, a gdy go nie ma — wybrany rachunek firmy
    const supabase = createServiceRoleClient()
    const selected = String(form.get('bank_account_id') ?? '')
    const { data: accounts } = await supabase.from('company_bank_accounts').select('id, account_number').eq('company_id', companyId)
    const acc = accountKey(preview.account, (accounts ?? []).find(a => a.id === selected)?.account_number)
    const keys = assignKeys(acc, preview.transactions)
    const have = await existingKeys(supabase, companyId, keys).catch(() => new Set<string>())
    const hash = fileHash(buf)
    const before = await previousUpload(supabase, companyId, hash)
    const transactions = preview.transactions.map((t, i) => ({ ...t, duplicate: have.has(keys[i]) }))
    const dup = transactions.filter(t => t.duplicate).length
    const warnings = [
      ...(before ? [`Ten plik był już wgrany ${before}.`] : []),
      ...(dup ? [`${dup} z ${transactions.length} operacji już jest w systemie — są odznaczone i nie zostaną zapisane drugi raz.`] : []),
      ...preview.warnings,
    ]
    return NextResponse.json({ ...preview, transactions, warnings, duplicates: dup, file_hash: hash, file_name: file.name.slice(0, 200) })
  } catch (e) {
    console.error('[bank pdf-preview]', (e as Error).message)
    return NextResponse.json({ error: 'Nie udało się odczytać PDF. Spróbuj ponownie albo wgraj wyciąg w MT940/CSV.' }, { status: 502 })
  }
}
