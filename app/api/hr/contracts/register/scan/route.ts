import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess, jsonError } from '@/lib/auth/company-access'
import { formFile, StagedFileError } from '@/lib/storage/upload-staging'
import { handleContractScan } from '@/lib/hr/contracts/register-chat'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * Skan podpisanej umowy ze spinacza w czacie MiSKi (dopisek „podpisana umowa”).
 * POST formData { companyId, file (albo pola staged*), note } → { reply } albo { matched: false },
 * gdy nie rozpoznano osoby – wtedy czat zapisuje plik zwykłą drogą w „Moje dokumenty”.
 */
export async function POST(request: NextRequest) {
  const fd = await request.formData().catch(() => null)
  const companyId = (fd?.get('companyId') as string | null) ?? null
  const auth = await requireCompanyAccess(companyId, { permission: 'hr', module: 'hr', write: true })
  if (auth.error) return auth.error
  let file: File | null
  try {
    file = await formFile(fd, companyId)
  } catch (e) {
    return jsonError(400, e instanceof StagedFileError ? safeErrorText(e.message) : 'Nie udało się odczytać pliku')
  }
  if (!file) return apiError(400, 'file_missing')
  const reply = await handleContractScan(
    { companyId: companyId!, userId: auth.access.user.id, canHr: true, source: 'miska' },
    {
      bytes: new Uint8Array(await file.arrayBuffer()),
      contentType: file.type || 'application/octet-stream',
      name: file.name,
    },
    String(fd?.get('note') ?? ''),
  )
  if (!reply) return NextResponse.json({ matched: false })
  return NextResponse.json({ matched: true, reply })
}
