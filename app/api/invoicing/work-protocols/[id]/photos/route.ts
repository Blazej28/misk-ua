import { apiError } from '@/lib/http/api-errors'
import crypto from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { dbError, guardCompany } from '@/lib/invoicing/api-guard'
import { putPrivateFile } from '@/lib/storage/private-blob'
import { MAX_PROTOCOL_PHOTOS, type ProtocolPhoto } from '@/lib/invoicing/work-protocols'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const MAX_SIZE = 12 * 1024 * 1024
const EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
}

/**
 * POST /api/invoicing/work-protocols/[id]/photos (multipart: file, stage = before | after, label?)
 * Zdjęcie auta do protokołu: prywatny Blob documents/<firma>/protokoly/<protokół>/…, widoczne tylko dla firmy.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = createServiceRoleClient()
  const { data: p } = await supabase.from('work_protocols').select('id, company_id, photos').eq('id', id).maybeSingle()
  if (!p) return apiError(404, 'protocol_not_found')
  const g = await guardCompany(p.company_id as string, 'invoices', undefined, 'offers', true)
  if (g.error) return g.error
  const photos = ((p.photos ?? []) as ProtocolPhoto[]).slice()
  if (photos.length >= MAX_PROTOCOL_PHOTOS)
    return NextResponse.json({ error: `Najwyżej ${MAX_PROTOCOL_PHOTOS} zdjęć w protokole` }, { status: 400 })

  const fd = await request.formData().catch(() => null)
  const raw = fd?.get('file')
  if (!raw || typeof raw === 'string') return NextResponse.json({ error: 'Wybierz zdjęcie' }, { status: 400 })
  const file = raw as File
  if (file.size > MAX_SIZE) return NextResponse.json({ error: 'Zdjęcie jest za duże (maks. 12 MB)' }, { status: 400 })
  const ext = EXT[file.type]
  if (!ext) return NextResponse.json({ error: 'Dodaj zdjęcie JPG, PNG, WEBP albo HEIC' }, { status: 400 })
  const stage = fd?.get('stage') === 'before' ? 'before' : 'after'
  const label =
    String(fd?.get('label') ?? '')
      .trim()
      .slice(0, 120) || null

  const path = `documents/${p.company_id}/protokoly/${id}/${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`
  let url: string
  try {
    url = (await putPrivateFile(path, file, file.type)).url
  } catch (e) {
    console.error('[work-protocols/photos] upload', (e as Error).message)
    return NextResponse.json({ error: 'Nie udało się zapisać zdjęcia' }, { status: 500 })
  }
  photos.push({ url, stage, label })
  const { error } = await supabase
    .from('work_protocols')
    .update({ photos, updated_at: new Date().toISOString() })
    .eq('id', id)
  if (error) return dbError(error.message)
  return NextResponse.json({ photo: { url, stage, label }, photos })
}
