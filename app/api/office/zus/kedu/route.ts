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
import { dueDateFor } from '@/lib/office/core'
import { saveObligations } from '@/lib/tax/save'
import { collectRcaPersons } from '@/lib/zus/employer-data'
import { collectSickness } from '@/lib/zus/sickness-data'
import {
  buildDraEmployer,
  buildDraSelf,
  buildKedu,
  buildRca,
  buildRsa,
  validateRsa,
  type RsaEntry,
  employerTotals,
  fpExemptByAge,
  validateEmployerInput,
  type DraEmployerInput,
  type HealthForm,
  type RcaPerson,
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
 * Plik KEDU 5.6 do importu w ePłatniku / Płatniku:
 *  - JDG bez wypłat dla innych osób w miesiącu: DRA właściciela (składki wyłącznie za siebie),
 *  - firma z pracownikami / zleceniobiorcami (także spółka): DRA z sumami i raport RCA z blokiem dla każdej osoby
 *    (właściciel JDG też w RCA). Osoby z list płac (data wypłaty w miesiącu) i rachunków do umów zlecenia
 *    (data wystawienia w miesiącu).
 * Składki właściciela z ustawień ZUS w KPiR, zdrowotna z księgi. Bez download zwraca podgląd z kwotami i ostrzeżeniami.
 *
 * POST { company_id, owner_pesel?, title_code?, accident_rate? } – zapamiętuje dane klienta do kolejnych plików.
 */
type OwnerPart = {
  titleCode: TitleCode
  social: { base: number; emerytalna: number; rentowa: number; chorobowa: number; wypadkowa: number; fp: number }
  health: { form: HealthForm; income: number; base: number; amount: number }
  pesel: string | null
  lastName: string | null
  firstName: string | null
  birthDate: string | null
  kpirAccidentRate: number | null
}

/** Dane do pliku KEDU klienta za miesiąc: DRA właściciela albo DRA + RCA pracodawcy, z blokadami i ostrzeżeniami. */
async function prepare(companyId: string, month: string, reqCode: string | null) {
  const supabase = createServiceRoleClient()
  const [y, m] = month.split('-').map(Number)

  const [company, zusSet, employees, workers] = await Promise.all([
    supabase.from('companies').select('id, name, nip, regon, legal_form, tax_form').eq('id', companyId).single(),
    supabase.from('zus_client_settings').select('*').eq('company_id', companyId).maybeSingle(),
    supabase.from('employees').select('id', { count: 'exact', head: true }).eq('company_id', companyId),
    supabase.from('attendance_workers').select('id', { count: 'exact', head: true }).eq('company_id', companyId),
  ])
  if (company.error || !company.data) return null
  const c = company.data
  const saved = (zusSet.data ?? null) as { owner_pesel?: string | null; title_code?: string | null; accident_rate?: number | null; pays_benefits?: boolean | null } | null
  const isJdg = !c.legal_form || c.legal_form === 'jdg'
  const hasStaff = (employees.count ?? 0) > 0 || (workers.count ?? 0) > 0
  const p = pitParams(y)
  const filledOn = new Date().toISOString().slice(0, 10)
  const dueDay = zusDueDay(c.legal_form)

  const blockers: string[] = []
  const warnings: string[] = []

  // właściciel JDG: składki społeczne z ustawień ZUS w KPiR, zdrowotna z księgi
  let owner: OwnerPart | null = null
  if (isJdg) {
    const form = pitFormOf(c.tax_form)
    if (!form) blockers.push('Ustaw w karcie firmy formę opodatkowania: skala, liniowy albo ryczałt (karta podatkowa nie jest obsługiwana).')
    else {
      const book = await buildKpirBook(companyId, y)
      if (!book.ready) blockers.push('Brak ksiąg (KPiR / ewidencji) dla tej firmy.')
      const pit = computePitYear(book)
      const s = book.settings
      if (s.zus_variant === 'brak') blockers.push('W ustawieniach ZUS właściciela jest „Bez składek społecznych” – ten plik jest dla osób płacących ZUS z działalności.')
      const rate = Number(saved?.accident_rate) > 0 ? Number(saved!.accident_rate) : Number(s.zus_accident_rate) > 0 ? Number(s.zus_accident_rate) : null
      const zus = socialZus({ variant: (s.zus_variant as ZusVariant) || 'duzy', sickness: !!s.zus_sickness, baseOverride: s.zus_base_override, accidentRate: rate ?? undefined })
      const prev = m > 1 ? pit.months[m - 2] : null
      const revenueToDate = pit.months.slice(0, m).reduce((a, x) => a + (x?.revenue ?? 0), 0)
      if (m === 1 && form !== 'ryczalt') warnings.push('Styczeń: składka zdrowotna liczy się od dochodu z grudnia poprzedniego roku – przyjęto minimum, sprawdź w ePłatniku.')
      const health = ownerHealthDetails(form, prev ? prev.income - (s.zus_deduct !== false ? prev.social : 0) : 0, revenueToDate, p)
      const titleCode: TitleCode = isTitleCode(reqCode)
        ? reqCode
        : isTitleCode(saved?.title_code)
          ? (saved!.title_code as TitleCode)
          : defaultTitleCode(s.zus_variant, s.zus_base_override)
      if (titleCode !== '0540' && s.zus_variant === 'ulga_na_start') warnings.push('Kod tytułu nie zgadza się z ustawieniem „Ulga na start” w KPiR – sprawdź.')
      const pesel = saved?.owner_pesel ?? null
      owner = {
        titleCode,
        social: titleCode === '0540' ? { base: 0, emerytalna: 0, rentowa: 0, chorobowa: 0, wypadkowa: 0, fp: 0 } : zus,
        health: { form, ...health },
        pesel,
        lastName: s.owner_last_name ?? null,
        firstName: s.owner_first_name ?? null,
        birthDate: s.owner_birth_date ?? (pesel ? birthDateFromPesel(pesel) : null),
        kpirAccidentRate: rate,
      }
    }
  }

  const accidentRatePct = Number(saved?.accident_rate) > 0 ? Number(saved!.accident_rate) : owner?.kpirAccidentRate ?? 1.67
  const payer = {
    nip: c.nip ?? '',
    regon: c.regon ?? null,
    shortName: c.name ?? '',
    ...(isJdg && owner ? { pesel: owner.pesel, lastName: owner.lastName, firstName: owner.firstName, birthDate: owner.birthDate } : {}),
  }

  // pracownicy i zleceniobiorcy z list płac i rachunków
  // zwolnienia lekarskie i przerwy z Kadry → Nieobecności (raport RSA, zdrowotna od wynagrodzenia chorobowego, DRA blok V)
  const sickness = (employees.count ?? 0) > 0 ? await collectSickness(supabase, companyId, month) : { entries: [] as RsaEntry[], sickPay: [], benefits: { sickness: 0, accident: 0 } }
  const staff = hasStaff
    ? await collectRcaPersons(supabase, companyId, month, { accidentRatePct, minWage: p.minWage, sickPay: sickness.sickPay })
    : { persons: [], warnings: [] }
  const mode: 'self' | 'employer' = isJdg && !staff.persons.length ? 'self' : 'employer'

  let self: DraSelfInput | null = null
  let employer: DraEmployerInput | null = null
  if (mode === 'self') {
    if (owner) {
      if (!owner.pesel) warnings.push('Brak PESEL właściciela – ePłatnik może poprosić o uzupełnienie danych płatnika.')
      if (hasStaff) warnings.push('W tym miesiącu nie ma wypłat z list płac ani rachunków do umów zlecenia – plik zawiera tylko DRA właściciela.')
      if (sickness.entries.length) warnings.push('Są zwolnienia lub przerwy pracowników w tym miesiącu, ale bez wypłat – raport RSA dodaj w ePłatniku.')
      self = {
        month,
        dueDay,
        payer,
        titleCode: owner.titleCode,
        socialBase: owner.social.base,
        accidentRatePct,
        emerytalna: owner.social.emerytalna,
        rentowa: owner.social.rentowa,
        chorobowa: owner.social.chorobowa,
        wypadkowa: owner.social.wypadkowa,
        fp: owner.social.fp,
        health: owner.health,
        filledOn,
      }
      blockers.push(...validateDraInput(self))
    }
  } else {
    if (!isJdg && !hasStaff) blockers.push('Spółka nie ma w Kadrach pracowników ani zleceniobiorców – nie ma kogo rozliczyć w DRA.')
    const persons = [...staff.persons]
    if (owner) {
      if (!owner.pesel) blockers.push('Wpisz PESEL właściciela – przy pracownikach właściciel rozlicza swoje składki w raporcie RCA.')
      persons.unshift(ownerRcaPerson(owner))
    }
    warnings.push(...staff.warnings)
    if (sickness.sickPay.length)
      warnings.push('Wynagrodzenie chorobowe z Kadry → Nieobecności jest w podstawie zdrowotnej. Na liście płac w kwocie brutto ma być tylko wynagrodzenie za pracę, inaczej składki policzą się dwa razy.')
    if (!saved?.pays_benefits && sickness.entries.some(e => e.code === '313' || e.code === '314'))
      warnings.push('Zasiłki tego klienta wypłaca ZUS – w RSA są tylko okresy, bez kwot.')
    warnings.push(
      'Plik nie obejmuje zasiłków macierzyńskich i opiekuńczych, wpłat dodatkowych do PPK ani ulg w FP i FGŚP (np. po zatrudnieniu bezrobotnego 50+, po urlopie macierzyńskim) – dopisz je w ePłatniku. Składki zleceniobiorców liczone od rachunków wystawionych w tym miesiącu – gdy zleceniobiorca ma inny tytuł (etat, własna firma, student), popraw jego raport w ePłatniku.',
    )
    employer = { month, dueDay, payer, accidentRatePct, persons, filledOn, benefits: saved?.pays_benefits ? sickness.benefits : undefined, rsa: sickness.entries }
    blockers.push(...validateEmployerInput(employer), ...validateRsa(sickness.entries))
  }

  return { c, self, employer, blockers, warnings, saved, owner, dueDay, accidentRatePct, isJdg, mode }
}

export async function GET(request: NextRequest) {
  const u = await requireAccountantPanel()
  if (u.error) return u.error
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id') ?? ''
  const month = sp.get('month') ?? ''
  if (!inScope(u.scope, companyId)) return NextResponse.json({ error: 'Brak dostępu do firmy' }, { status: 403 })
  if (!MONTH_RE.test(month)) return NextResponse.json({ error: 'Nieprawidłowy okres' }, { status: 400 })
  const prep = await prepare(companyId, month, sp.get('title_code'))
  if (!prep) return NextResponse.json({ error: 'Nie znaleziono firmy' }, { status: 404 })
  const { c, self, employer, blockers, warnings, saved, owner, dueDay, accidentRatePct, isJdg, mode } = prep
  const supabase = createServiceRoleClient()
  const { data: obligation } = await supabase.from('tax_obligations').select('amount, due_date, sent_at, notes').eq('company_id', companyId).eq('month', month).eq('tax_type', 'ZUS').maybeSingle()

  if (sp.get('download') === '1') {
    if (blockers.length || (!self && !employer)) return NextResponse.json({ error: blockers.join(' ') || 'Nie można utworzyć pliku' }, { status: 422 })
    const xml = self
      ? buildKedu([buildDraSelf(self)])
      : buildKedu([
          buildDraEmployer(employer!, 1),
          buildRca(employer!, 2),
          ...(employer!.rsa?.length ? [buildRsa({ month, payer: employer!.payer, entries: employer!.rsa, filledOn: employer!.filledOn }, 3)] : []),
        ])
    // data pobrania pliku (bez oznaczania DRA jako wysłanej)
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
    {
      company: { id: c.id, name: c.name, nip: c.nip },
      mode,
      is_jdg: isJdg,
      input: self,
      totals: self ? draTotals(self) : null,
      employer: employer
        ? {
            dueDay,
            accidentRatePct,
            titleCode: owner?.titleCode ?? null,
            totals: employerTotals(employer),
            persons: employer.persons.map(x => ({
              name: `${x.lastName} ${x.firstName}`.trim(),
              source: x.source ?? '',
              titleCode: x.titleCode,
              base: x.pensionBase,
              insured: Math.round((x.ub.emerytalna + x.ub.rentowa + x.ub.chorobowa + x.ub.wypadkowa) * 100) / 100,
              payer: Math.round((x.pl.emerytalna + x.pl.rentowa + x.pl.wypadkowa) * 100) / 100,
              health: x.health,
              funds: Math.round((x.fp + x.fgsp) * 100) / 100,
              computed: personNotes(x, month),
            })),
            rsa: (employer.rsa ?? []).map(e => ({ name: `${e.lastName} ${e.firstName}`.trim(), code: e.code, from: e.from, to: e.to, days: e.days ?? null, amount: e.amount ?? null })),
            pays_benefits: !!saved?.pays_benefits,
          }
        : null,
      blockers,
      warnings,
      owner_pesel: saved?.owner_pesel ?? null,
      obligation: obligation ? { amount: Number(obligation.amount), due_date: obligation.due_date, sent_at: obligation.sent_at } : null,
      accident_rate: saved?.accident_rate ?? null,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

/** Krótko, co aplikacja wyliczyła sama dla osoby (do dyskretnej wzmianki w podglądzie). */
function personNotes(x: RcaPerson, month: string): string[] {
  const n: string[] = []
  if (x.source === 'właściciel') return ['składki z ustawień ZUS w KPiR, zdrowotna z księgi']
  if (x.fpRelief && x.pensionBase > 0) n.push('bez FP i FGŚP – ulga z Kadr')
  else if (x.fgsp === 0 && x.pensionBase > 0 && fpExemptByAge(x.pesel, month)) n.push('bez FP i FGŚP – wiek z PESEL')
  else if (x.fp === 0 && x.pensionBase > 0) n.push('bez FP – podstawa poniżej minimalnej')
  if (x.ppkPayer) n.push('PPK pracodawcy 1,5%')
  if (x.pensionBase === 0 && x.health > 0 && !x.sickPay) n.push('tylko zdrowotna – inny tytuł do ubezpieczeń')
  if ((x.pensionDigit ?? '0') !== '0' || (x.disabilityDigit ?? '0') !== '0') n.push(`kod tytułu ${x.titleCode} ${x.pensionDigit ?? '0'} ${x.disabilityDigit ?? '0'} z Kadr`)
  if (x.idType && x.idType !== 'P') n.push(x.idType === '2' ? 'paszport zamiast PESEL' : 'dowód osobisty zamiast PESEL')
  if (x.sickPay) n.push(`wynagrodzenie chorobowe ${x.sickPay.toFixed(2).replace('.', ',')} zł tylko w zdrowotnej`)
  if (x.workTime && x.workTime.num !== x.workTime.den) n.push(`wymiar etatu ${x.workTime.num}/${x.workTime.den} z umowy`)
  return n
}

function ownerRcaPerson(o: OwnerPart): RcaPerson {
  const s = o.social
  return {
    lastName: o.lastName ?? '',
    firstName: o.firstName ?? '',
    pesel: o.pesel ?? '',
    titleCode: o.titleCode,
    pensionBase: s.base,
    sicknessBase: s.chorobowa > 0 ? s.base : 0,
    accidentBase: s.base,
    ub: { emerytalna: s.emerytalna, rentowa: s.rentowa, chorobowa: s.chorobowa, wypadkowa: s.wypadkowa },
    pl: { emerytalna: 0, rentowa: 0, wypadkowa: 0 },
    healthBase: o.health.base,
    health: o.health.amount,
    zdr: o.health,
    fp: s.fp,
    fgsp: 0,
    source: 'właściciel',
  }
}

export async function POST(request: NextRequest) {
  const u = await requireAccountantPanel()
  if (u.error) return u.error
  const body = await request.json().catch(() => ({}))
  const companyId = String(body.company_id ?? '')
  if (!inScope(u.scope, companyId)) return NextResponse.json({ error: 'Brak dostępu do firmy' }, { status: 403 })

  // kwota z DRA → „Składki i podatki klientów” (szkic albo od razu do klienta)
  if (body.action === 'obligation') {
    const month = String(body.month ?? '')
    if (!MONTH_RE.test(month)) return NextResponse.json({ error: 'Nieprawidłowy okres' }, { status: 400 })
    const prep = await prepare(companyId, month, typeof body.title_code === 'string' ? body.title_code : null)
    if (!prep) return NextResponse.json({ error: 'Nie znaleziono firmy' }, { status: 404 })
    if (prep.blockers.length || (!prep.self && !prep.employer)) return NextResponse.json({ error: prep.blockers.join(' ') || 'Brak kwoty' }, { status: 422 })
    const amount = prep.self ? draTotals(prep.self).toPay : employerTotals(prep.employer!).toPay
    const sb = createServiceRoleClient()
    const { data: tpl } = await sb.from('tax_obligation_templates').select('account_number').eq('company_id', companyId).eq('tax_type', 'ZUS').maybeSingle()
    const r = await saveObligations({
      companyId,
      month,
      items: [{ tax_type: 'ZUS', amount, due_date: dueDateFor(month, prep.dueDay), account_number: tpl?.account_number ?? null, notes: 'Kwota z deklaracji DRA (plik KEDU)' }],
      send: body.send === true,
      userId: u.user.id,
    })
    if ('error' in r) return NextResponse.json({ error: r.error }, { status: 500 })
    return NextResponse.json({ ok: true, amount, sent: body.send === true })
  }
  if (body.action === 'pays_benefits') {
    const sb = createServiceRoleClient()
    const { error } = await sb
      .from('zus_client_settings')
      .upsert({ company_id: companyId, pays_benefits: body.value === true, updated_by: u.user.id, updated_at: new Date().toISOString() }, { onConflict: 'company_id' })
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true })
  }
  const pesel = String(body.owner_pesel ?? '').replace(/\D/g, '')
  if (pesel && !(pesel.length === 11 && peselChecksumOk(pesel))) return NextResponse.json({ error: 'Błędny PESEL' }, { status: 400 })
  const code = body.title_code ?? null
  if (code !== null && !isTitleCode(code)) return NextResponse.json({ error: 'Nieznany kod tytułu' }, { status: 400 })
  const rateRaw = body.accident_rate === null || body.accident_rate === undefined || body.accident_rate === '' ? null : Number(String(body.accident_rate).replace(',', '.'))
  if (rateRaw !== null && !(rateRaw > 0 && rateRaw < 10)) return NextResponse.json({ error: 'Stopa wypadkowa musi być między 0 a 10%' }, { status: 400 })
  const supabase = createServiceRoleClient()
  const { error } = await supabase
    .from('zus_client_settings')
    .upsert({ company_id: companyId, owner_pesel: pesel || null, title_code: code, accident_rate: rateRaw === null ? null : Math.round(rateRaw * 100) / 100, updated_by: u.user.id, updated_at: new Date().toISOString() }, { onConflict: 'company_id' })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}
