import { logDataExport } from '@/lib/access-history'
import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireAccountantPanel } from '@/lib/auth/company-access'
import { inScope } from '@/lib/office/server'
import { birthDateFromPesel } from '@/lib/hr/pesel'
import { resolveOwnerIdentity } from '@/lib/zus/owner-pesel'
import type { Payer } from '@/lib/zus/kedu'
import {
  buildIwaFile,
  iwaAverage,
  iwaDeadline,
  iwaFileName,
  iwaPkd,
  iwaRequired,
  validateIwa,
  type IwaInput,
} from '@/lib/zus/iwa'
import { collectIwaMonths } from '@/lib/zus/iwa-data'
import { assertRead } from '@/lib/db-missing'
import { safeErrorText } from '@/lib/security/safe-error'
import { todayInCountry } from '@/lib/today'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const count = (v: string | null) => {
  const n = Number(String(v ?? '').replace(',', '.'))
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0
}

/**
 * GET /api/office/zus/iwa?company_id&year=RRRR – podgląd ZUS IWA za rok: liczba ubezpieczonych w miesiącach,
 * przeciętna, czy trzeba składać, termin, PKD z karty firmy.
 * Z download=1&pkd&average&injured&serious&hazardous – plik KEDU z dokumentem ZUSIWA do importu w ePłatniku.
 */
export async function GET(request: NextRequest) {
  const u = await requireAccountantPanel({ permission: 'hr', module: 'hr' })
  if (u.error) return u.error
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id') ?? ''
  const year = Number(sp.get('year'))
  if (!inScope(u.scope, companyId)) return apiError(403, 'company_forbidden')
  if (!Number.isInteger(year) || year < 2003 || year > 2100) return apiError(400, 'invalid_year')
  const supabase = createServiceRoleClient()

  const [company, zusSet, pit] = await Promise.all([
    supabase.from('companies').select('id, name, nip, regon, legal_form, pkd_main').eq('id', companyId).single(),
    supabase.from('zus_client_settings').select('*').eq('company_id', companyId).maybeSingle(),
    supabase
      .from('pit_settings')
      .select('zus_variant, owner_first_name, owner_last_name, owner_birth_date')
      .eq('company_id', companyId)
      .eq('year', year)
      .maybeSingle(),
  ])
  if (company.error || !company.data) return apiError(404, 'company_not_found')
  const c = company.data
  const saved = (zusSet.data ?? null) as { owner_pesel?: string | null; title_code?: string | null } | null
  const s = (pit.data ?? null) as {
    zus_variant?: string | null
    owner_first_name?: string | null
    owner_last_name?: string | null
    owner_birth_date?: string | null
  } | null
  const isJdg = !c.legal_form || c.legal_form === 'jdg'
  const ident = isJdg ? await resolveOwnerIdentity(supabase, { id: c.id, nip: c.nip }, saved?.owner_pesel) : null
  // właściciel JDG z ubezpieczeniem wypadkowym: płaci społeczne (nie „bez składek” ani „ulga na start”)
  const ownerInsured =
    isJdg && !!s && s.zus_variant !== 'brak' && s.zus_variant !== 'ulga_na_start' && saved?.title_code !== '0540'
  const ownerName = `${s?.owner_first_name ?? ''} ${s?.owner_last_name ?? ''}`.trim() || 'właściciel'

  const payer: Payer = {
    nip: c.nip ?? '',
    regon: c.regon ?? null,
    shortName: c.name ?? '',
    ...(isJdg
      ? {
          pesel: ident?.pesel ?? null,
          lastName: s?.owner_last_name ?? ident?.lastName ?? null,
          firstName: s?.owner_first_name ?? ident?.firstName ?? null,
          birthDate: s?.owner_birth_date ?? (ident?.pesel ? birthDateFromPesel(ident.pesel) : null),
        }
      : {}),
  }

  if (sp.get('download') === '1') {
    const input: IwaInput = {
      year,
      payer,
      averageInsured: count(sp.get('average')),
      pkd: sp.get('pkd') ?? '',
      injured: count(sp.get('injured')),
      seriousInjured: count(sp.get('serious')),
      hazardous: count(sp.get('hazardous')),
      filledOn: todayInCountry(),
    }
    const errs = validateIwa(input)
    if (errs.length) return NextResponse.json({ error: errs.join(' ') }, { status: 422 })
    // PESEL-e i wynagrodzenia wychodzą z programu: ślad w Historii dostępów firmy
    await logDataExport(c.id, u.user, `Plik IWA (ZUS) za ${year}`)
    return new NextResponse(buildIwaFile(input), {
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Content-Disposition': `attachment; filename="${iwaFileName(year, c.nip ?? '')}"`,
        'Cache-Control': 'no-store',
      },
    })
  }

  // Miesiąc, którego nie udało się odczytać, zaniżyłby przeciętną: przerywamy zamiast liczyć zero osób (PERF-04)
  let months: Awaited<ReturnType<typeof collectIwaMonths>>
  try {
    assertRead('ustawienia ZUS', zusSet, pit)
    months = await collectIwaMonths(supabase, companyId, year, { ownerInsured, ownerName })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText((e as Error).message) }, { status: 503 })
  }
  const counts = months.map(m => m.count)
  const warnings: string[] = []
  if (isJdg && !s)
    warnings.push(
      `Brak ustawień ZUS właściciela w KPiR za ${year} – właściciel nie jest wliczony. Dopisz go w przeciętnej, jeśli płacił składki społeczne.`,
    )
  if (!c.nip) warnings.push('Firma nie ma NIP w karcie – uzupełnij przed pobraniem pliku.')
  warnings.push(
    'Liczby osób pochodzą z list płac, rachunków do zleceń i nieobecności w aplikacji (wg miesiąca wypłaty). Jeśli klient miał ubezpieczonych spoza aplikacji albo ktoś był cały miesiąc na urlopie bezpłatnym, wychowawczym lub macierzyńskim, popraw przeciętną.',
  )
  return NextResponse.json(
    {
      year,
      months,
      average: iwaAverage(counts),
      ...iwaRequired(counts),
      deadline: iwaDeadline(year),
      pkd: iwaPkd(c.pkd_main) ?? '',
      owner_counted: ownerInsured,
      warnings,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
