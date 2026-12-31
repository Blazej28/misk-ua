import { safeErrorText } from '@/lib/security/safe-error'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { ipRateLimited } from '@/lib/security/ip-rate-limit'
import { HISTORY_FILE_MAX, HISTORY_FILE_TYPES, readInsuranceHistory } from '@/lib/hr/insurance-history'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const err = (status: number, error: string) => NextResponse.json({ error: safeErrorText(error) }, { status, headers: { 'Cache-Control': 'no-store' } })

/** Prośba o historię ubezpieczeń wysłana pracownikowi linkiem (losowy token, ważny 30 dni). */
async function byToken(token: string) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return { error: err(404, 'Link nie istnieje') }
  const { data } = await createServiceRoleClient()
    .from('insurance_history_requests')
    .select('id, company_id, employee_id, expires_at, completed_at')
    .eq('token', token)
    .maybeSingle()
  if (!data) return { error: err(404, 'Link nie istnieje. Poproś pracodawcę o nowy.') }
  if (Date.parse(data.expires_at as string) < Date.now()) return { error: err(410, 'Link wygasł. Poproś pracodawcę o nowy.') }
  return { req: data as { id: string; company_id: string; employee_id: string; expires_at: string; completed_at: string | null } }
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const g = await byToken((await params).token)
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const [{ data: company }, { data: emp }] = await Promise.all([
    supabase.from('companies').select('name').eq('id', g.req.company_id).maybeSingle(),
    supabase.from('employees').select('first_name').eq('id', g.req.employee_id).maybeSingle(),
  ])
  return NextResponse.json(
    { company_name: company?.name ?? '', first_name: emp?.first_name ?? '', expires_at: g.req.expires_at, completed_at: g.req.completed_at },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

/** POST multipart file → AI odczytuje okresy ubezpieczenia i zapisuje je w kartotece (plik nie jest przechowywany). */
export async function POST(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const token = (await params).token
  const g = await byToken(token)
  if (g.error) return g.error
  // Link jest jednorazowy, a każda próba to odczyt AI na koszt firmy: limit prób (przegląd 15.12, E8)
  if (g.req.completed_at) return err(409, 'Historia została już przesłana. Jeśli trzeba ją poprawić, poproś pracodawcę o nowy link.')
  if (await ipRateLimited(`insurance-history:${token}`, request.headers, 5, 60 * 60 * 1000))
    return err(429, 'Za dużo prób. Spróbuj za godzinę.')
  const form = await request.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof Blob) || !file.size) return err(400, 'Wybierz PDF albo zdjęcie')
  if (!HISTORY_FILE_TYPES.includes(file.type)) return err(400, 'Wgraj PDF albo zdjęcie (JPG, PNG)')
  if (file.size > HISTORY_FILE_MAX) return err(400, 'Plik może mieć najwyżej 4 MB')
  const periods = await readInsuranceHistory({ bytes: new Uint8Array(await file.arrayBuffer()), mime: file.type, companyId: g.req.company_id })
  if (!periods?.length) return err(422, 'Nie udało się odczytać okresów. Spróbuj wyraźniejszego pliku (najlepiej PDF z eZUS).')
  const supabase = createServiceRoleClient()
  // Zajęcie linku przed zapisem: dwa równoczesne wysłania nie zapiszą okresów dwa razy
  const { data: claimed } = await supabase
    .from('insurance_history_requests')
    .update({ completed_at: new Date().toISOString() })
    .eq('id', g.req.id)
    .is('completed_at', null)
    .select('id')
  if (!claimed?.length) return err(409, 'Historia została już przesłana.')
  const { error } = await supabase.from('insurance_periods').insert(
    periods.map(p => ({ company_id: g.req.company_id, employee_id: g.req.employee_id, date_from: p.from, date_to: p.to, payer: p.payer, source: 'employee' })),
  )
  if (error) {
    await supabase.from('insurance_history_requests').update({ completed_at: null }).eq('id', g.req.id)
    return err(500, 'Nie udało się zapisać. Spróbuj ponownie.')
  }
  return NextResponse.json({ ok: true, periods: periods.length })
}
