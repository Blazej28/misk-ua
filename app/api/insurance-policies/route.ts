import { storagePathInUse } from '@/lib/security/storage-path'
import { deleteStoredFiles, storedPath } from '@/lib/storage/retention'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess, requireRowCompanyAccess } from '@/lib/auth/company-access'
import { cleanPolicyInput, policyDatesError } from '@/lib/insurance/policy-input'
import { monthRange, policyStatus, todayInPoland } from '@/lib/insurance/status'
import { companyVehiclesForMatch, policyVehicleFor } from '@/lib/vehicles/policy-match'
import {
  matchPolicyVehicle,
  resolvePolicyVehicleId,
  type MatchVehicle,
  type PolicyVehicleMatch,
} from '@/lib/vehicles/policy-vehicle'

const vehicleBrief = (v: MatchVehicle) => ({
  id: v.id,
  registration: v.registration,
  make: v.make ?? null,
  model: v.model ?? null,
  archived: Boolean(v.archived_at),
})

/** Co pokazać przy polisie w polu „Auto” (auto wynika z polisy, wybór tylko bez danych auta albo przy kilku pasujących). */
function vehicleLink(match: PolicyVehicleMatch, vehicleId: string | null, vehicles: MatchVehicle[]) {
  const byId = (id: string | null) => (id ? vehicles.find(v => v.id === id) : undefined)
  const linked = byId(vehicleId)
  return {
    kind: match.kind,
    vehicle: linked ? vehicleBrief(linked) : null,
    candidates:
      match.kind === 'ambiguous'
        ? match.candidateIds
            .map(id => byId(id))
            .filter((v): v is MatchVehicle => Boolean(v))
            .map(vehicleBrief)
        : [],
    parsed: match.kind === 'matched' || match.kind === 'ambiguous' || match.kind === 'missing' ? match.parsed : null,
  }
}

// GET — lista polis dla firmy
export async function GET(request: NextRequest) {
  const __g = await requireCompanyAccess(new URL(request.url).searchParams.get('company_id'), {
    view: 'fleet',
    module: 'insurance',
  })
  if (__g.error) return __g.error
  const supabase = createServiceRoleClient()
  const { searchParams } = new URL(request.url)
  const companyId = searchParams.get('company_id')
  const policyNumber = searchParams.get('policy_number')
  const month = searchParams.get('month') // Format: YYYY-MM — filtruj co płatne/wygasające w tym miesiącu

  if (!companyId) {
    return NextResponse.json({ error: 'company_id jest wymagane' }, { status: 400 })
  }
  const range = month ? monthRange(month) : null
  if (month && !range) return NextResponse.json({ error: 'Nieprawidłowy miesiąc (RRRR-MM)' }, { status: 400 })

  try {
    let query = supabase
      .from('insurance_policies')
      .select('*')
      .eq('company_id', companyId)
      .order('end_date', { ascending: true })

    if (policyNumber) {
      query = query.ilike('policy_number', `%${policyNumber}%`)
    }

    if (range) {
      // Polisy, które wygasają lub mają płatność w danym miesiącu (każda data osobno w całym przedziale)
      const within = (col: string) => `and(${col}.gte.${range.from},${col}.lt.${range.next})`
      query = query.or(`${within('end_date')},${within('next_payment_date')}`)
    }

    const { data, error } = await query

    if (error) throw error

    // Oblicz status każdej polisy dynamicznie
    const today = todayInPoland()

    // Auto wynika z polisy (nr rej. / VIN). Odczyt tylko je wylicza; zapis: syncPolicyVehicles (zmiana auta, cron)
    const vehicles = await companyVehiclesForMatch(companyId)
    const policies = (data || []).map(p => {
      const status = policyStatus(p.status, p.end_date, today)
      const match = matchPolicyVehicle(p, vehicles)
      const vehicleId = resolvePolicyVehicleId(match, p.vehicle_id).vehicleId
      return { ...p, status, vehicle_id: vehicleId, vehicle_link: vehicleLink(match, vehicleId, vehicles) }
    })

    // Dokumenty przypięte do polis w „Moje dokumenty” (OWU, IPID, klauzule, aneksy – „Co z tym zrobić?” → „Dodaj do polisy”)
    const ids = policies.map(p => p.id)
    const linked = ids.length
      ? ((
          await supabase
            .from('documents')
            .select('id, file_name, file_url, insurance_policy_id')
            .eq('company_id', companyId)
            .in('insurance_policy_id', ids)
            .limit(1000)
        ).data ?? [])
      : []
    const withDocs = policies.map(p => ({
      ...p,
      linked_documents: linked
        .filter(d => d.insurance_policy_id === p.id && d.file_url !== p.document_url)
        .map(d => ({ id: String(d.id), name: String(d.file_name ?? ''), url: (d.file_url as string | null) ?? null })),
    }))

    return NextResponse.json({ policies: withDocs })
  } catch (error) {
    console.error('[insurance-policies GET]', error)
    return NextResponse.json({ error: 'Błąd pobierania polis' }, { status: 500 })
  }
}

// POST — dodaj nową polisę
export async function POST(request: NextRequest) {
  const __b = await request
    .clone()
    .json()
    .catch(() => ({}))
  const __g = await requireCompanyAccess(__b?.company_id, { permission: 'fleet', module: 'insurance', write: true })
  if (__g.error) return __g.error
  const supabase = createServiceRoleClient()
  try {
    const body = (await request.json()) as Record<string, unknown>
    const { fields, error: invalid } = cleanPolicyInput(body, false, String(body.company_id ?? ''))
    if (invalid) return NextResponse.json({ error: invalid }, { status: 400 })

    // Auto (moduł Pojazdy) wynika z polisy: numer rejestracyjny / VIN w przedmiocie ubezpieczenia
    const companyId = String(body.company_id)
    const requested = body.vehicle_id === undefined || body.vehicle_id === '' ? undefined : body.vehicle_id
    const pv = await policyVehicleFor(
      companyId,
      {
        policy_type: fields.policy_type as string,
        insured_object: fields.insured_object as string | null,
        notes: fields.notes as string | null,
      },
      requested,
    )
    if (pv.error && requested !== undefined) return NextResponse.json({ error: pv.error }, { status: 400 })
    const vehicleId = pv.vehicleId

    const { data, error } = await supabase
      .from('insurance_policies')
      .insert({
        ...fields,
        vehicle_id: vehicleId,
        status: 'active',
        company_id: String(body.company_id),
        created_by: __g.access.user.id,
        updated_at: new Date().toISOString(),
      })
      .select()
      .single()

    if (error) throw error
    return NextResponse.json({ policy: data, message: 'Polisa zapisana' })
  } catch (error) {
    console.error('[insurance-policies POST]', error)
    return NextResponse.json({ error: 'Błąd zapisu polisy' }, { status: 500 })
  }
}

// PATCH — aktualizuj polisę
export async function PATCH(request: NextRequest) {
  const __b = await request
    .clone()
    .json()
    .catch(() => ({}))
  const __g = await requireRowCompanyAccess('insurance_policies', __b?.id, {
    permission: 'fleet',
    module: 'insurance',
    write: true,
  })
  if (__g.error) return __g.error
  const supabase = createServiceRoleClient()
  try {
    const body = (await request.json()) as Record<string, unknown>
    const id = body.id as string | undefined
    if (!id) return NextResponse.json({ error: 'id jest wymagane' }, { status: 400 })
    const { fields, error: invalid } = cleanPolicyInput(body, true, __g.companyId)
    if (invalid) return NextResponse.json({ error: invalid }, { status: 400 })

    const { data: cur, error: readError } = await supabase
      .from('insurance_policies')
      .select('policy_type, insured_object, notes, vehicle_id, start_date, end_date')
      .eq('id', id)
      .single()
    if (readError) throw readError
    // Zmieniona jedna data musi pasować do drugiej, już zapisanej
    if (fields.start_date || fields.end_date) {
      const datesError = policyDatesError(fields.start_date ?? cur.start_date, fields.end_date ?? cur.end_date)
      if (datesError) return NextResponse.json({ error: datesError }, { status: 400 })
    }

    const updates: Record<string, unknown> = { ...fields, updated_at: new Date().toISOString() }
    // Auto wynika z polisy; ręczny wybór tylko przy polisie bez danych auta albo spośród kilku pasujących aut
    if (body.vehicle_id !== undefined || 'insured_object' in fields || 'notes' in fields || 'policy_type' in fields) {
      const requested = body.vehicle_id
      const pv = await policyVehicleFor(String(__g.companyId), { ...cur, ...fields } as never, requested)
      if (pv.error && requested !== undefined) return NextResponse.json({ error: pv.error }, { status: 400 })
      updates.vehicle_id = pv.vehicleId
    }
    // Nowa data końca (np. po odnowieniu): przypomnienia mają przyjść ponownie
    if (fields.end_date && cur.end_date !== fields.end_date) {
      updates.reminder_month_sent_at = null
      updates.reminder_week_sent_at = null
    }

    const { data, error } = await supabase.from('insurance_policies').update(updates).eq('id', id).select().single()

    if (error) throw error
    return NextResponse.json({ policy: data })
  } catch (error) {
    console.error('[insurance-policies PATCH]', error)
    return NextResponse.json({ error: 'Błąd aktualizacji' }, { status: 500 })
  }
}

// DELETE — usuń polisę
export async function DELETE(request: NextRequest) {
  const __g = await requireRowCompanyAccess('insurance_policies', new URL(request.url).searchParams.get('id'), {
    permission: 'fleet',
    module: 'insurance',
    write: true,
  })
  if (__g.error) return __g.error
  const supabase = createServiceRoleClient()
  const { searchParams } = new URL(request.url)
  const id = searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'id jest wymagane' }, { status: 400 })

  const { data: files } = await supabase
    .from('insurance_policies')
    .select('document_url, payment_confirmation_url')
    .eq('id', id)
    .maybeSingle()
  const { error } = await supabase.from('insurance_policies').delete().eq('id', id)
  if (error) return NextResponse.json({ error: 'Błąd usuwania' }, { status: 500 })
  // Pliki polisy razem z nią (C-09) – poza plikiem dokumentu z „Moje dokumenty”, z którego polisa powstała
  await deletePolicyFiles([files?.document_url, files?.payment_confirmation_url])
  return NextResponse.json({ success: true })
}

async function deletePolicyFiles(urls: (string | null | undefined)[]) {
  const supabase = createServiceRoleClient()
  const gone: string[] = []
  for (const u of urls) {
    const path = storedPath(u)
    if (!path) continue
    const inUse = await Promise.all([
      storagePathInUse('documents', 'file_path', path),
      storagePathInUse('insurance_policies', 'document_url', String(u)),
      storagePathInUse('insurance_policies', 'payment_confirmation_url', String(u)),
    ])
    if (!inUse.some(Boolean)) gone.push(path)
  }
  if (gone.length) await deleteStoredFiles(gone)
}
