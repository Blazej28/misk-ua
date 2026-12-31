import { NextRequest, NextResponse } from 'next/server'
import { apiError } from '@/lib/http/api-errors'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { companyIdsForUser, requireAccountantPanel } from '@/lib/auth/company-access'
import { MAX_UPLOAD_BYTES } from '@/lib/storage/upload-limits'
import { decodeText } from '@/lib/import/text'
import { readXlsx } from '@/lib/import/xlsx'
import { pdfPlainText } from '@/lib/pdf/text'
import { sniffMime } from '@/lib/files/mime'
import { lookupCompanyByNip } from '@/lib/registry/company-lookup'
import { extractNips } from '@/lib/przeniesienie/client-core'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * POST multipart (file) – Panel Bomba: NIP klienta odczytany z jego dokumentu (JPK, e-Deklaracja, CEIDG, PDF z tekstem,
 * Excel) i dane firmy z rejestrów, do formularza „Nowy klient od starego biura”. Plik nie jest zapisywany.
 * NIP-y firm, które ta osoba już ma w MiSK (własne biuro, obecni klienci), są pomijane.
 */
export async function POST(request: NextRequest) {
  const panel = await requireAccountantPanel()
  if (panel.error) return panel.error
  const user = panel.user
  const fd = await request.formData().catch(() => null)
  const file = fd?.get('file')
  if (!(file instanceof File) || file.size === 0) return apiError(400, 'file_choose')
  if (file.size > MAX_UPLOAD_BYTES) return NextResponse.json({ error: 'Plik jest za duży' }, { status: 400 })
  const bytes = new Uint8Array(await file.arrayBuffer())
  const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
  let text = ''
  try {
    if (sniffMime(bytes) === 'application/pdf') text = (await pdfPlainText(bytes, 3)) ?? ''
    else if (ext === 'xlsx') text = readXlsx(bytes).slice(0, 200).flat().join(' ')
    else if (['xml', 'csv', 'txt', 'sta', 'mt940'].includes(ext) || sniffMime(bytes) === 'application/xml')
      text = decodeText(bytes.slice(0, 512 * 1024))
  } catch {
    text = ''
  }
  if (!text.trim())
    return NextResponse.json({
      nip: null,
      message: 'Із цього файлу не вдасться зчитати код (скан або фото). Введіть його вручну.',
    })
  // NIP-y firm, które ta osoba już ma (własne biuro, obecni klienci), pomijamy – szukamy nowego klienta
  const ids = (await companyIdsForUser(user, { officeRoles: true })) ?? []
  const { data: own } = ids.length
    ? await createServiceRoleClient().from('companies').select('nip').in('id', ids.slice(0, 500))
    : { data: [] }
  const exclude = ((own ?? []) as { nip: string | null }[]).map(r => r.nip ?? '').filter(Boolean)
  const nips = extractNips(text, exclude)
  if (!nips.length)
    return NextResponse.json({ nip: null, message: 'У цьому файлі не знайдено коду компанії. Введіть його вручну.' })
  const r = await lookupCompanyByNip(nips[0])
  return NextResponse.json({ nip: nips[0], others: nips.slice(1, 4), company: r.ok ? r.data : null })
}
