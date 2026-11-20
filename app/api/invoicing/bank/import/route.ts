import { NextRequest, NextResponse } from 'next/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { decodeStatement, parseStatement } from '@/lib/bank/parse'
import { sanitizeTx, PDF_MAX_TX } from '@/lib/bank/pdf'
import { saveStatement } from '@/lib/bank/save'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * POST /api/invoicing/bank/import
 *  - multipart: file, company_id, bank_account_id?, auto=1 — wgranie wyciągu MT940 / camt.053 / CSV,
 *  - JSON: { company_id, bank_account_id?, file_name, account?, transactions[], auto? } — zatwierdzenie
 *    podglądu wyciągu PDF (operacje odczytane wcześniej przez /bank/pdf-preview i sprawdzone przez użytkownika).
 */
export async function POST(request: NextRequest) {
  if ((request.headers.get('content-type') ?? '').includes('application/json')) return importConfirmedPdf(request)

  const form = await request.formData().catch(() => null)
  if (!form) return NextResponse.json({ error: 'Wyślij plik wyciągu' }, { status: 400 })
  const companyId = String(form.get('company_id') ?? '')
  const g = await guardCompany(companyId, 'finance')
  if (g.error) return g.error
  const file = form.get('file')
  if (!(file instanceof File)) return NextResponse.json({ error: 'Brak pliku' }, { status: 400 })
  if (file.size > 5 * 1024 * 1024) return NextResponse.json({ error: 'Plik jest za duży (maks. 5 MB)' }, { status: 400 })

  const buf = new Uint8Array(await file.arrayBuffer())
  if (new TextDecoder('latin1').decode(buf.subarray(0, 1024)).includes('%PDF-')) {
    return NextResponse.json({ error: 'Wyciąg PDF wgraj przez podgląd (przeciągnij go na stronie Wyciągi bankowe).' }, { status: 400 })
  }
  const parsed = parseStatement(decodeStatement(buf))
  if (!parsed.transactions.length) {
    return NextResponse.json({ error: parsed.warnings[0] ?? 'W pliku nie znaleziono operacji' }, { status: 400 })
  }
  const r = await saveStatement({
    companyId,
    userId: g.user.id,
    fileName: file.name,
    format: parsed.format,
    account: parsed.account,
    bankAccountId: String(form.get('bank_account_id') ?? '') || null,
    transactions: parsed.transactions,
    auto: form.get('auto') !== '0',
  })
  if (r.error !== undefined) return dbError(r.error)
  const warnings = [...parsed.warnings, ...((r.result.warnings as string[]) ?? [])].slice(0, 10)
  return NextResponse.json({ ...r.result, warnings })
}

async function importConfirmedPdf(request: NextRequest) {
  const body = await request.json().catch(() => null)
  const companyId = typeof body?.company_id === 'string' ? body.company_id : ''
  const g = await guardCompany(companyId, 'finance')
  if (g.error) return g.error
  if (!Array.isArray(body.transactions) || !body.transactions.length) {
    return NextResponse.json({ error: 'Brak operacji do zapisania' }, { status: 400 })
  }
  if (body.transactions.length > PDF_MAX_TX) {
    return NextResponse.json({ error: `Za dużo operacji naraz (maks. ${PDF_MAX_TX})` }, { status: 400 })
  }
  const { transactions, skipped } = sanitizeTx(body.transactions)
  if (!transactions.length) return NextResponse.json({ error: 'Żadna operacja nie ma poprawnej daty i kwoty' }, { status: 400 })
  const r = await saveStatement({
    companyId,
    userId: g.user.id,
    fileName: typeof body.file_name === 'string' ? body.file_name : 'wyciag.pdf',
    format: 'pdf',
    account: typeof body.account === 'string' ? body.account : null,
    bankAccountId: typeof body.bank_account_id === 'string' && body.bank_account_id ? body.bank_account_id : null,
    transactions,
    auto: body.auto !== false,
  })
  if (r.error !== undefined) return dbError(r.error)
  const warnings = [...(skipped ? [`Pominięto ${skipped} niepoprawnych wierszy`] : []), ...((r.result.warnings as string[]) ?? [])].slice(0, 10)
  return NextResponse.json({ ...r.result, warnings })
}
