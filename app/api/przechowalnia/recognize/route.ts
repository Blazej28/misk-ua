import { NextRequest, NextResponse } from 'next/server'
import { errorJson, guardCompanyTires } from '@/lib/przechowalnia/api'
import {
  RECOGNIZE_MAX_BYTES,
  RECOGNIZE_MAX_PHOTOS,
  RECOGNIZE_TYPES,
  recognizeTires,
} from '@/lib/przechowalnia/recognize'
import { T } from '@/lib/przechowalnia/texts'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** POST (multipart: company_id, file[] do 4 zdjęć) — odczyt opon ze zdjęć przez AI; nic nie zapisuje. */
export async function POST(request: NextRequest) {
  const form = await request.formData().catch(() => null)
  const companyId = typeof form?.get('company_id') === 'string' ? (form!.get('company_id') as string) : null
  const g = await guardCompanyTires(companyId, true)
  if (g.error) return g.error
  const files = (form?.getAll('file') ?? [])
    .filter((f): f is File => typeof f === 'object' && f !== null && 'arrayBuffer' in f)
    .slice(0, RECOGNIZE_MAX_PHOTOS)
  const ok = files.filter(f => RECOGNIZE_TYPES.includes((f.type || '').toLowerCase()) && f.size <= RECOGNIZE_MAX_BYTES)
  if (!ok.length) return errorJson(files.length ? T.err.photoType : T.photo.nothing)
  const images = await Promise.all(
    ok.map(async f => ({ bytes: new Uint8Array(await f.arrayBuffer()), mime: f.type.toLowerCase() })),
  )
  const reading = await recognizeTires({
    images,
    companyId: companyId!,
    caption: typeof form?.get('caption') === 'string' ? String(form!.get('caption')) : null,
  })
  if (!reading) return errorJson(T.photo.failed, 502)
  return NextResponse.json({ reading })
}
