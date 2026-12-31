import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { putPrivateFile } from '@/lib/storage/private-blob'
import { analyzeDocument } from '@/lib/documents/analyze'
import { formFile, StagedFileError } from '@/lib/storage/upload-staging'
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_MB } from '@/lib/storage/upload-limits'
import { safeErrorText } from '@/lib/security/safe-error'

/**
 * POST /api/insurance-policies/file  (multipart: company_id, kind = policy | payment, file albo staged* – plik ponad 4 MB wysłany wcześniej do magazynu)
 * Zapisuje plik polisy albo potwierdzenia płatności w prywatnym Blob (documents/<firma>/polisy/...).
 * Dla pliku polisy AI odczytuje dane (numer, typ, ubezpieczyciel, przedmiot, okres, składka),
 * którymi formularz „Dodaj polisę” uzupełnia puste pola.
 */
export const maxDuration = 90
export const dynamic = 'force-dynamic'

const ALLOWED = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']

export async function POST(request: NextRequest) {
  const fd = await request.formData().catch(() => null)
  const companyId = (fd?.get('company_id') as string | null) ?? null
  const g = await requireCompanyAccess(companyId, { permission: 'fleet', module: 'insurance', write: true })
  if (g.error) return g.error
  const kind = fd?.get('kind') === 'payment' ? 'payment' : 'policy'
  let file: File | null
  try {
    file = await formFile(fd, companyId)
  } catch (e) {
    if (e instanceof StagedFileError) return NextResponse.json({ error: safeErrorText(e?.message) }, { status: 400 })
    throw e
  }
  if (!file) return apiError(400, 'file_choose')
  if (file.size > MAX_UPLOAD_BYTES)
    return NextResponse.json({ error: `Plik jest za duży (maks. ${MAX_UPLOAD_MB} MB)` }, { status: 400 })
  if (!ALLOWED.includes(file.type))
    return NextResponse.json({ error: 'Dodaj plik PDF albo zdjęcie (JPG, PNG, WEBP)' }, { status: 400 })

  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-120) || 'plik'
  const path = `documents/${companyId}/polisy/${Date.now()}-${kind === 'payment' ? 'platnosc' : 'polisa'}-${safeName}`
  let url: string
  try {
    url = (await putPrivateFile(path, file, file.type)).url
  } catch (e) {
    console.error('[insurance-policies/file] upload error', e)
    return NextResponse.json({ error: 'Nie udało się przesłać pliku' }, { status: 500 })
  }

  if (kind === 'payment') return NextResponse.json({ url, name: file.name })

  const supabase = createServiceRoleClient()
  const { data: company } = await supabase.from('companies').select('name, nip').eq('id', companyId).maybeSingle()
  const analysis = await analyzeDocument({
    file: { bytes: new Uint8Array(await file.arrayBuffer()), mime: file.type, name: file.name },
    company: { name: company?.name ?? '', nip: company?.nip ?? null },
    companyId,
  })
  const p = analysis.policy
  const extracted = p
    ? {
        policy_number: p.number,
        policy_type: p.type,
        insurer_name: p.insurer,
        insured_object: p.insuredObject,
        start_date: p.startDate,
        end_date: p.endDate,
        premium_amount: p.premium,
        premium_frequency: p.frequency,
      }
    : null
  return NextResponse.json({
    url,
    name: file.name,
    extracted,
    message: extracted ? null : 'AI nie rozpoznało w pliku polisy. Uzupełnij dane ręcznie.',
  })
}
