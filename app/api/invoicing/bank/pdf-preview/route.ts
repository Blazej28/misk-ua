import { NextRequest, NextResponse } from 'next/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { checkPdf, parsePdfStatement, PDF_MAX_BYTES } from '@/lib/bank/pdf'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

/**
 * POST /api/invoicing/bank/pdf-preview (multipart: file, company_id)
 * Odczytuje operacje z wyciągu PDF i zwraca je do podglądu. Niczego nie zapisuje w bazie;
 * zapis następuje dopiero po zatwierdzeniu w /api/invoicing/bank/import (JSON).
 */
export async function POST(request: NextRequest) {
  const form = await request.formData().catch(() => null)
  if (!form) return NextResponse.json({ error: 'Wyślij plik PDF' }, { status: 400 })
  const g = await guardCompany(String(form.get('company_id') ?? ''), 'finance')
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
    return NextResponse.json({ ...preview, file_name: file.name.slice(0, 200) })
  } catch (e) {
    console.error('[bank pdf-preview]', (e as Error).message)
    return NextResponse.json({ error: 'Nie udało się odczytać PDF. Spróbuj ponownie albo wgraj wyciąg w MT940/CSV.' }, { status: 502 })
  }
}
