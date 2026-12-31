import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccess } from '@/lib/hr/access'
import { formFile, StagedFileError } from '@/lib/storage/upload-staging'
import { addPostingFile, removePostingFile } from '@/lib/hr/posting/files'
import { isPostingFileKind } from '@/lib/hr/posting/self-core'
import { FILES, UI } from '@/lib/hr/posting/posting-texts'
import { postingDbError } from '@/lib/hr/posting/db'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

async function postingCompany(id: string) {
  const { data, error } = await createServiceRoleClient()
    .from('hr_postings')
    .select('company_id')
    .eq('id', id)
    .maybeSingle()
  return { companyId: (data?.company_id as string | undefined) ?? null, error }
}

/**
 * POST formData { file (albo pola staged*), kind: a1 | declaration | other } – plik przy delegowaniu.
 * Skan A1 i potwierdzenie zgłoszenia MiSKa od razu czyta; wynik to propozycja do zatwierdzenia („Wpisz dane”).
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { companyId, error } = await postingCompany(id)
  if (error) return postingDbError(error)
  if (!companyId) return NextResponse.json({ error: UI.errors.notFound }, { status: 404 })
  const auth = await requireHrAccess(companyId, { write: true })
  if (auth.error) return auth.error
  const fd = await request.formData().catch(() => null)
  let file: File | null
  try {
    file = await formFile(fd, companyId)
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof StagedFileError ? safeErrorText(e.message) : FILES.errors.noFile },
      { status: 400 },
    )
  }
  if (!file) return NextResponse.json({ error: FILES.errors.noFile }, { status: 400 })
  const kindRaw = fd?.get('kind')
  const kind = isPostingFileKind(kindRaw) ? kindRaw : 'other'
  const r = await addPostingFile(createServiceRoleClient(), {
    companyId,
    postingId: id,
    kind,
    bytes: new Uint8Array(await file.arrayBuffer()),
    mime: file.type || 'application/octet-stream',
    name: file.name || 'plik',
    userId: auth.access.user.id,
    read: true,
  })
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json({ file: r.file, files: r.files, proposal: r.proposal })
}

/** DELETE ?path – usuwa plik z delegowania. */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const path = request.nextUrl.searchParams.get('path') ?? ''
  const { companyId, error } = await postingCompany(id)
  if (error) return postingDbError(error)
  if (!companyId) return NextResponse.json({ error: UI.errors.notFound }, { status: 404 })
  const auth = await requireHrAccess(companyId, { write: true })
  if (auth.error) return auth.error
  const r = await removePostingFile(createServiceRoleClient(), companyId, id, path)
  if (!r.ok) return NextResponse.json({ error: FILES.errors.notFound }, { status: 404 })
  return NextResponse.json({ files: r.files })
}
