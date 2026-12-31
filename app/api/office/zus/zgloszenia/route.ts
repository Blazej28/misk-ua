import { logDataExport } from '@/lib/access-history'
import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireAccountantPanel } from '@/lib/auth/company-access'
import { inScope } from '@/lib/office/server'
import { birthDateFromPesel } from '@/lib/hr/pesel'
import { resolveOwnerIdentity } from '@/lib/zus/owner-pesel'
import { buildKedu } from '@/lib/zus/kedu'
import {
  buildZua,
  buildZwua,
  buildZza,
  isNfzCode,
  registrationFileName,
  validateRegistration,
  type Payer,
} from '@/lib/zus/registration'
import { collectRegistrations } from '@/lib/zus/registration-data'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { todayInCountry } from '@/lib/today'

export const dynamic = 'force-dynamic'

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/

/**
 * GET /api/office/zus/zgloszenia?company_id&month=YYYY-MM[&download=1&keys=a,b][&nfz=11R]
 * Zgłoszenia ZUA (początek umowy) i wyrejestrowania ZWUA (koniec umowy) pracowników i zleceniobiorców w miesiącu,
 * z Kadr. Z download – plik KEDU z wybranymi dokumentami (zapisuje datę pobrania, żeby nie zgłaszać dwa razy).
 * POST { company_id, nfz_code } – zapamiętuje oddział NFZ klienta.
 */
export async function GET(request: NextRequest) {
  const u = await requireAccountantPanel({ permission: 'hr', module: 'hr' })
  if (u.error) return u.error
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id') ?? ''
  const month = sp.get('month') ?? ''
  if (!inScope(u.scope, companyId)) return apiError(403, 'company_forbidden')
  if (!MONTH_RE.test(month)) return apiError(400, 'invalid_period')
  const supabase = createServiceRoleClient()

  const [company, zusSet, pit, done, items] = await Promise.all([
    supabase.from('companies').select('id, name, nip, regon, legal_form').eq('id', companyId).single(),
    supabase.from('zus_client_settings').select('*').eq('company_id', companyId).maybeSingle(),
    supabase
      .from('pit_settings')
      .select('owner_first_name, owner_last_name, owner_birth_date')
      .eq('company_id', companyId)
      .order('year', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase.from('zus_registrations').select('person_key, kind, event_date, generated_at').eq('company_id', companyId),
    collectRegistrations(supabase, companyId, month),
  ])
  if (company.error || !company.data) return apiError(404, 'company_not_found')
  const c = company.data
  const saved = (zusSet.data ?? null) as { owner_pesel?: string | null; nfz_code?: string | null } | null
  const isJdg = !c.legal_form || c.legal_form === 'jdg'
  const ident = isJdg ? await resolveOwnerIdentity(supabase, { id: c.id, nip: c.nip }, saved?.owner_pesel) : null
  const owner = (pit.data ?? null) as {
    owner_first_name?: string | null
    owner_last_name?: string | null
    owner_birth_date?: string | null
  } | null
  const payer: Payer = {
    nip: c.nip ?? '',
    regon: c.regon ?? null,
    shortName: c.name ?? '',
    ...(isJdg
      ? {
          pesel: ident?.pesel ?? null,
          lastName: owner?.owner_last_name ?? ident?.lastName ?? null,
          firstName: owner?.owner_first_name ?? ident?.firstName ?? null,
          birthDate: owner?.owner_birth_date ?? (ident?.pesel ? birthDateFromPesel(ident.pesel) : null),
        }
      : {}),
  }
  const nfzReq = sp.get('nfz')
  const nfz = isNfzCode(nfzReq) ? nfzReq : isNfzCode(saved?.nfz_code) ? saved!.nfz_code! : null
  const doneBy = new Map(
    ((done.data ?? []) as { person_key: string; kind: string; event_date: string; generated_at: string }[]).map(d => [
      `${d.person_key}:${d.kind}:${d.event_date}`,
      d.generated_at,
    ]),
  )
  const personKey = (key: string) => key.split(':').slice(0, 2).join(':')
  const today = todayInCountry()

  const list = items.map(it => ({
    ...it,
    errors: validateRegistration({ payer, person: it.person }),
    generated_at: doneBy.get(it.key) ?? null,
  }))

  if (sp.get('download') === '1') {
    const keys = new Set((sp.get('keys') ?? '').split(',').filter(Boolean))
    const chosen = list.filter(it => keys.has(it.key))
    if (!chosen.length) return NextResponse.json({ error: 'Nie wybrano nikogo' }, { status: 400 })
    if (chosen.some(it => it.kind === 'zua' || it.kind === 'zza') && !nfz)
      return NextResponse.json({ error: 'Wybierz oddział NFZ' }, { status: 422 })
    const errs = chosen.flatMap(it => it.errors)
    if (errs.length) return NextResponse.json({ error: [...new Set(errs)].join(' ') }, { status: 422 })
    const docs = chosen.map((it, n) =>
      it.kind === 'zua'
        ? buildZua({ payer, person: it.person, from: it.date, nfz: nfz!, filledOn: today }, n + 1)
        : it.kind === 'zza'
          ? buildZza({ payer, person: it.person, from: it.date, nfz: nfz!, filledOn: today }, n + 1)
          : buildZwua({ payer, person: it.person, lastDay: it.date, filledOn: today }, n + 1),
    )
    await supabase.from('zus_registrations').upsert(
      chosen.map(it => ({
        company_id: companyId,
        person_key: personKey(it.key),
        kind: it.kind,
        event_date: it.date,
        generated_at: new Date().toISOString(),
        generated_by: u.user.id,
      })),
      { onConflict: 'company_id,person_key,kind,event_date' },
    )
    // PESEL-e i wynagrodzenia wychodzą z programu: ślad w Historii dostępów firmy
    await logDataExport(c.id, u.user, `Zgłoszenia do ZUS za ${month}`)
    return new NextResponse(buildKedu(docs), {
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Content-Disposition': `attachment; filename="${registrationFileName(month, c.nip ?? '')}"`,
        'Cache-Control': 'no-store',
      },
    })
  }

  const warnings: string[] = []
  if (list.some(it => it.kind === 'zua' && !it.person.address?.postalCode))
    warnings.push(
      'Adresy z Kadr nie mają kodu pocztowego albo gminy w osobnym polu – plik wpisuje miejscowość jako gminę; uzupełnij kod pocztowy w ePłatniku.',
    )
  if (list.some(it => it.kind === 'zua'))
    warnings.push(
      'Dobrowolne chorobowe zleceniobiorcy, prawo do emerytury lub renty i niepełnosprawność (kod tytułu) biorą się z „Dane do ZUS” w Kadrach. Zleceniobiorca z zaznaczonym innym tytułem do ubezpieczeń dostaje zgłoszenie ZZA (tylko zdrowotne).',
    )

  return NextResponse.json(
    {
      items: list.map(it => ({
        key: it.key,
        kind: it.kind,
        date: it.date,
        deadline: it.deadline,
        name: `${it.person.lastName} ${it.person.firstName}`.trim(),
        title_code: it.person.titleCode,
        source: it.source,
        errors: it.errors,
        generated_at: it.generated_at,
      })),
      nfz_code: nfz,
      warnings,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

export async function POST(request: NextRequest) {
  const u = await requireAccountantPanel({ permission: 'hr', module: 'hr', write: true })
  if (u.error) return u.error
  const body = await request.json().catch(() => ({}))
  const companyId = String(body.company_id ?? '')
  if (!inScope(u.scope, companyId)) return apiError(403, 'company_forbidden')
  const code = body.nfz_code ?? null
  if (code !== null && !isNfzCode(code)) return NextResponse.json({ error: 'Nieznany oddział NFZ' }, { status: 400 })
  const supabase = createServiceRoleClient()
  const { error } = await supabase
    .from('zus_client_settings')
    .upsert(
      { company_id: companyId, nfz_code: code, updated_by: u.user.id, updated_at: new Date().toISOString() },
      { onConflict: 'company_id' },
    )
  if (error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  return NextResponse.json({ ok: true })
}
