import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireAccountantPanel } from '@/lib/auth/company-access'
import { inScope } from '@/lib/office/server'
import { buildKpirBook } from '@/lib/kpir/book'
import { computePitYear, pitFormOf } from '@/lib/kpir/settlement'
import { pitParams } from '@/lib/pit/params'
import { socialZus, type ZusVariant } from '@/lib/settlement/zus'
import { birthDateFromPesel, peselChecksumOk } from '@/lib/hr/pesel'
import { zusDueDay } from '@/lib/zus/status'
import {
  buildDraSelf,
  buildKedu,
  defaultTitleCode,
  draTotals,
  isTitleCode,
  keduFileName,
  ownerHealthDetails,
  validateDraInput,
  type DraSelfInput,
  type TitleCode,
} from '@/lib/zus/kedu'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/

/**
 * GET /api/office/zus/kedu?company_id&month=YYYY-MM[&title_code=0510][&download=1]
 * Deklaracja ZUS DRA właściciela JDG (składki wyłącznie za siebie) jako plik KEDU 5.6 do importu w ePłatniku / Płatniku.
 * Składki społeczne z ustawień ZUS właściciela (KPiR i zaliczki PIT), zdrowotna z księgi (dochód z poprzedniego
 * miesiąca albo przychód od początku roku przy ryczałcie). Bez download zwraca podgląd z kwotami i ostrzeżeniami.
 *
 * POST { company_id, owner_pesel?, title_code? } – zapamiętuje PESEL właściciela i kod tytułu dla kolejnych plików.
 */
export async function GET(request: NextRequest) {
  const u = await requireAccountantPanel()
  if (u.error) return u.error
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id') ?? ''
  const month = sp.get('month') ?? ''
  if (!inScope(u.scope, companyId)) return NextResponse.json({ error: 'Brak dostępu do firmy' }, { status: 403 })
  if (!MONTH_RE.test(month)) return NextResponse.json({ error: 'Nieprawidłowy okres' }, { status: 400 })
  const supabase = createServiceRoleClient()
  const [y, m] = month.split('-').map(Number)

  const [company, zusSet, employees, workers] = await Promise.all([
    supabase.from('companies').select('id, name, nip, regon, legal_form, tax_form').eq('id', companyId).single(),
    supabase.from('zus_client_settings').select('owner_pesel, title_code').eq('company_id', companyId).maybeSingle(),
    supabase.from('employees').select('id', { count: 'exact', head: true }).eq('company_id', companyId),
    supabase.from('attendance_workers').select('id', { count: 'exact', head: true }).eq('company_id', companyId).eq('active', true),
  ])
  if (company.error || !company.data) return NextResponse.json({ error: 'Nie znaleziono firmy' }, { status: 404 })
  const c = company.data

  const blockers: string[] = []
  const warnings: string[] = []
  if (c.legal_form && c.legal_form !== 'jdg')
    blockers.push('Plik KEDU robimy na razie tylko dla jednoosobowej działalności (JDG). Spółki i wspólnicy – w kolejnym etapie.')
  const form = pitFormOf(c.tax_form)
  if (!form) blockers.push('Ustaw w karcie firmy formę opodatkowania: skala, liniowy albo ryczałt (karta podatkowa nie jest obsługiwana).')
  if ((employees.count ?? 0) > 0 || (workers.count ?? 0) > 0)
    blockers.push('Klient zatrudnia pracowników lub zleceniobiorców – DRA musi zawierać ich składki (z raportami RCA). Ten plik obejmuje tylko właściciela, więc dla takich firm jeszcze go nie robimy.')

  let input: DraSelfInput | null = null
  if (form) {
    const book = await buildKpirBook(companyId, y)
    if (!book.ready) blockers.push('Brak ksiąg (KPiR / ewidencji) dla tej firmy.')
    const pit = computePitYear(book)
    const s = book.settings
    const p = pitParams(y)
    const zus = socialZus({ variant: (s.zus_variant as ZusVariant) || 'duzy', sickness: !!s.zus_sickness, baseOverride: s.zus_base_override, accidentRate: s.zus_accident_rate })
    if (s.zus_variant === 'brak') blockers.push('W ustawieniach ZUS właściciela jest „Bez składek społecznych” – ten plik jest dla osób płacących ZUS z działalności.')
    const prev = m > 1 ? pit.months[m - 2] : null
    const revenueToDate = pit.months.slice(0, m).reduce((a, x) => a + (x?.revenue ?? 0), 0)
    if (m === 1 && form !== 'ryczalt') warnings.push('Styczeń: składka zdrowotna liczy się od dochodu z grudnia poprzedniego roku – przyjęto minimum, sprawdź w ePłatniku.')
    const health = ownerHealthDetails(form, prev ? prev.income - (s.zus_deduct !== false ? prev.social : 0) : 0, revenueToDate, p)
    const saved = zusSet.data
    const reqCode = sp.get('title_code')
    const titleCode: TitleCode = isTitleCode(reqCode)
      ? reqCode
      : isTitleCode(saved?.title_code)
        ? (saved!.title_code as TitleCode)
        : defaultTitleCode(s.zus_variant, s.zus_base_override)
    const social = titleCode === '0540' ? { base: 0, emerytalna: 0, rentowa: 0, chorobowa: 0, wypadkowa: 0, fp: 0 } : zus
    if (titleCode !== '0540' && s.zus_variant === 'ulga_na_start') warnings.push('Kod tytułu nie zgadza się z ustawieniem „Ulga na start” w KPiR – sprawdź.')
    const pesel = saved?.owner_pesel ?? null
    if (!pesel) warnings.push('Brak PESEL właściciela – ePłatnik może poprosić o uzupełnienie danych płatnika.')
    input = {
      month,
      dueDay: zusDueDay(c.legal_form),
      payer: {
        nip: c.nip ?? '',
        regon: c.regon ?? null,
        pesel,
        shortName: c.name ?? '',
        lastName: s.owner_last_name,
        firstName: s.owner_first_name,
        birthDate: s.owner_birth_date ?? (pesel ? birthDateFromPesel(pesel) : null),
      },
      titleCode,
      socialBase: social.base,
      accidentRatePct: s.zus_accident_rate && Number(s.zus_accident_rate) > 0 ? Number(s.zus_accident_rate) : 1.67,
      emerytalna: social.emerytalna,
      rentowa: social.rentowa,
      chorobowa: social.chorobowa,
      wypadkowa: social.wypadkowa,
      fp: social.fp,
      health: { form, ...health },
      filledOn: new Date().toISOString().slice(0, 10),
    }
    blockers.push(...validateDraInput(input))
  }

  if (sp.get('download') === '1') {
    if (blockers.length || !input) return NextResponse.json({ error: blockers.join(' ') || 'Nie można utworzyć pliku' }, { status: 422 })
    const xml = buildKedu([buildDraSelf(input)])
    // data pobrania pliku (bez oznaczania DRA jako wysłanej); brak kolumny przed migracją 141 nie blokuje pobrania
    await supabase.from('zus_months').upsert({ company_id: companyId, month, kedu_generated_at: new Date().toISOString() }, { onConflict: 'company_id,month' })
    return new NextResponse(xml, {
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Content-Disposition': `attachment; filename="${keduFileName(month, c.nip ?? '')}"`,
        'Cache-Control': 'no-store',
      },
    })
  }

  return NextResponse.json(
    { company: { id: c.id, name: c.name, nip: c.nip }, input, totals: input ? draTotals(input) : null, blockers, warnings, owner_pesel: zusSet.data?.owner_pesel ?? null },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

export async function POST(request: NextRequest) {
  const u = await requireAccountantPanel()
  if (u.error) return u.error
  const body = await request.json().catch(() => ({}))
  const companyId = String(body.company_id ?? '')
  if (!inScope(u.scope, companyId)) return NextResponse.json({ error: 'Brak dostępu do firmy' }, { status: 403 })
  const pesel = String(body.owner_pesel ?? '').replace(/\D/g, '')
  if (pesel && !(pesel.length === 11 && peselChecksumOk(pesel))) return NextResponse.json({ error: 'Błędny PESEL' }, { status: 400 })
  const code = body.title_code ?? null
  if (code !== null && !isTitleCode(code)) return NextResponse.json({ error: 'Nieznany kod tytułu' }, { status: 400 })
  const supabase = createServiceRoleClient()
  const { error } = await supabase
    .from('zus_client_settings')
    .upsert({ company_id: companyId, owner_pesel: pesel || null, title_code: code, updated_by: u.user.id, updated_at: new Date().toISOString() }, { onConflict: 'company_id' })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}
