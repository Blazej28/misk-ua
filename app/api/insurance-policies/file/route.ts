import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { putPrivateFile } from '@/lib/storage/private-blob'
import { analyzeDocument } from '@/lib/documents/analyze'

/**
 * POST /api/insurance-policies/file  (multipart: company_id, kind = policy | payment, file)
 * Zapisuje plik polisy albo potwierdzenia płatności w prywatnym Blob (documents/<firma>/polisy/...).
 * Dla pliku polisy AI odczytuje dane (numer, typ, ubezpieczyciel, przedmiot, okres, składka),
 * którymi formularz „Dodaj polisę” uzupełnia puste pola.
 */
export const maxDuration = 90
export const dynamic = 'force-dynamic'

const MAX_FILE_SIZE = 15 * 1024 * 1024
const ALLOWED = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']

export async function POST(request: NextRequest) {
  const fd = await request.formData().catch(() => null)
  const companyId = (fd?.get('company_id') as string | null) ?? null
  const g = await requireCompanyAccess(companyId, { permission: 'finance', module: 'insurance' })
  if (g.error) return g.error
  const raw = fd?.get('file')
  const kind = fd?.get('kind') === 'payment' ? 'payment' : 'policy'
  if (!raw || typeof raw === 'string') return NextResponse.json({ error: 'Wybierz plik' }, { status: 400 })
  const file = raw as File
  if (file.size > MAX_FILE_SIZE) return NextResponse.json({ error: 'Plik jest za duży (maks. 15 MB)' }, { status: 400 })
  if (!ALLOWED.includes(file.type)) return NextResponse.json({ error: 'Dodaj plik PDF albo zdjęcie (JPG, PNG, WEBP)' }, { status: 400 })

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
