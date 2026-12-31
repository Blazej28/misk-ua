import { NextRequest, NextResponse } from 'next/server'
import { appBaseUrl } from '@/lib/email/signature'
import { MAX_COMM_FILE_BYTES, storeCustomerFile } from '@/lib/client-comm/files'
import { commGuard } from '@/lib/client-comm/guard'
import { CC_T } from '@/lib/client-comm/texts'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** POST (multipart: company_id, file) – zdjęcie albo dokument dla klienta; zwraca bezpieczny link /k/<token> (30 dni). */
export async function POST(request: NextRequest) {
  const form = await request.formData().catch(() => null)
  if (!form) return NextResponse.json({ error: CC_T.err.noFile }, { status: 400 })
  const g = await commGuard(String(form.get('company_id') ?? ''), 'send')
  if (g.error) return g.error
  const file = form.get('file')
  if (!(file instanceof File) || !file.size) return NextResponse.json({ error: CC_T.err.noFile }, { status: 400 })
  if (file.size > MAX_COMM_FILE_BYTES) return NextResponse.json({ error: CC_T.err.fileTooLarge }, { status: 413 })
  const r = await storeCustomerFile({
    companyId: g.companyId,
    buffer: await file.arrayBuffer(),
    name: file.name || 'plik',
    mime: file.type,
    createdBy: g.user.id,
  })
  if ('error' in r) return NextResponse.json({ error: r.error }, { status: 500 })
  return NextResponse.json({ ...r, url: `${appBaseUrl()}/k/${r.token}` })
}
