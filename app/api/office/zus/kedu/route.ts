import { logDataExport } from '@/lib/access-history'
import { apiError } from '@/lib/http/api-errors'
import { APP_LOCALE } from '@/lib/country'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireAccountantPanel } from '@/lib/auth/company-access'
import { inScope } from '@/lib/office/server'
import { buildKpirBook } from '@/lib/kpir/book'
import { computePitYear, pitFormOf } from '@/lib/kpir/settlement'
import { healthRyczaltAmounts, pitParamsForMonth } from '@/lib/pit/params'
import { fpFsConfirmed } from '@/lib/legal/confirmations'
import { keduParamBlockers } from '@/lib/zus/param-blockers'
import { socialZus, zusParams, ZUS_VARIANT_LABELS, type ZusVariant } from '@/lib/settlement/zus'
import { adviseTitleCode, type TitleCodeAdvice } from '@/lib/zus/title-code-advice'
import { estimateMzpMonths, mzpCounter, type MzpCounter } from '@/lib/zus/mzp-months'
import { lookupCompanyByNip } from '@/lib/registry/company-lookup'
import { birthDateFromPesel, peselChecksumOk } from '@/lib/hr/pesel'
import { zusDueDay } from '@/lib/zus/status'
import { dueDateFor } from '@/lib/office/core'
import { saveObligations } from '@/lib/tax/save'
import { collectRcaPersons } from '@/lib/zus/employer-data'
import { collectSickness } from '@/lib/zus/sickness-data'
import { resolveOwnerIdentity, OWNER_PESEL_SOURCE_LABEL, type OwnerPeselSource } from '@/lib/zus/owner-pesel'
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
  ownerKeduNotes,
} from '@/lib/zus/kedu'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { assertRead } from '@/lib/db-missing'
import { todayInCountry } from '@/lib/today'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/

/**
 * GET /api/office/zus/kedu?company_id&month=YYYY-MM[&title_code=0510][&download=1[&preview=1]]
 * (preview=1: ten sam XML do podglądu w oknie, bez zapisu „pobrany”)
 * Plik KEDU 5.7 do importu w ePłatniku / Płatniku:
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

const OWNER_PESEL_MISSING =
  'Brak PESEL właściciela – wpisz go w polu „PESEL właściciela” poniżej i kliknij „Zapamiętaj dane dla tego klienta” (albo w „KPiR i zaliczki PIT” → ustawienia). Bez niego ePłatnik może poprosić o uzupełnienie danych płatnika.'

function shiftMonthStr(month: string, n: number): string {
  const [yy, mm] = month.split('-').map(Number)
  const i = yy * 12 + (mm - 1) + n
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`
}

/** Awaria odczytu w prepare(): komunikat zamiast pustej odpowiedzi 500 i na pewno bez pliku. */
const readFailed = (e: unknown) => NextResponse.json({ error: safeErrorText((e as Error).message) }, { status: 503 })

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
  // Nieudany odczyt liczby osób dałby plik z samym właścicielem i zdaniem „nie ma wypłat” (PERF-04)
  assertRead('ustawienia ZUS i liczba pracowników', zusSet, employees, workers)
  if ((employees.count === null && !employees.error) || (workers.count === null && !workers.error))
    throw new Error('Nie udało się odczytać liczby pracowników. Spróbuj ponownie za chwilę.')
  const c = company.data
  const saved = (zusSet.data ?? null) as {
    owner_pesel?: string | null
    title_code?: string | null
    accident_rate?: number | null
    pays_benefits?: boolean | null
    business_start?: string | null
    mzp_months_used?: number | null
    mzp_used_until?: string | null
    mzp_verified_at?: string | null
  } | null
  const isJdg = !c.legal_form || c.legal_form === 'jdg'
  const ident = isJdg ? await resolveOwnerIdentity(supabase, { id: c.id, nip: c.nip }, saved?.owner_pesel) : null
  const hasStaff = (employees.count ?? 0) > 0 || (workers.count ?? 0) > 0
  // parametry z roku i miesiąca rozliczenia (styczeń: minimum zdrowotnej z poprzedniego roku składkowego)
  const p = pitParamsForMonth(y, m)
  const zp = zusParams(y, m)
  const filledOn = todayInCountry()
  const dueDay = zusDueDay(c.legal_form)

  const blockers: string[] = []
  const warnings: string[] = []
  if (isJdg && !zp.exact)
    blockers.push(
      `Brak parametrów składek przedsiębiorcy na ${y} r. (podstawy ZUS, minimalne wynagrodzenie, zdrowotna) – program nie liczy ich po cichu z poprzedniego roku. Zgłoś administracji.`,
    )

  // właściciel JDG: składki społeczne z ustawień ZUS w KPiR, zdrowotna z księgi
  let owner: OwnerPart | null = null
  let codeAdvice: TitleCodeAdvice | null = null
  let mzp: MzpCounter | null = null
  if (isJdg) {
    const form = pitFormOf(c.tax_form)
    if (!form)
      blockers.push(
        'Ustaw w karcie firmy formę opodatkowania: skala, liniowy albo ryczałt (karta podatkowa nie jest obsługiwana).',
      )
    else {
      const book = await buildKpirBook(companyId, y)
      if (!book.ready) blockers.push('Brak ksiąg (KPiR / ewidencji) dla tej firmy.')
      const pit = computePitYear(book)
      const s = book.settings
      if (s.zus_variant === 'brak')
        blockers.push(
          'W ustawieniach ZUS właściciela jest „Bez składek społecznych” – ten plik jest dla osób płacących ZUS z działalności.',
        )
      const rate =
        Number(saved?.accident_rate) > 0
          ? Number(saved!.accident_rate)
          : Number(s.zus_accident_rate) > 0
            ? Number(s.zus_accident_rate)
            : null
      const prev = m > 1 ? pit.months[m - 2] : null
      const revenueToDate = pit.months.slice(0, m).reduce((a, x) => a + (x?.revenue ?? 0) - (x?.socialDeduct ?? 0), 0)
      if (m === 1 && form !== 'ryczalt')
        warnings.push(
          'Styczeń: składka zdrowotna liczy się od dochodu z grudnia poprzedniego roku – przyjęto minimum, sprawdź w ePłatniku.',
        )
      // ryczałt bez komunikatu GUS: podgląd na symulacji, plik i kwota dla klienta zablokowane (ZDROW-RYCZ-2027)
      const hr = form === 'ryczalt' ? healthRyczaltAmounts(p, { simulate: true }) : null
      const health = ownerHealthDetails(
        form,
        prev ? prev.income - (s.zus_deduct !== false ? prev.social : 0) : 0,
        revenueToDate,
        hr ? { ...p, healthRyczalt: hr.amounts } : p,
      )
      // podpowiedź kodu: data rozpoczęcia, ulga na start (z KPiR albo wcześniej wybranego kodu), przychód z poprzedniego roku
      const [ulgaRow, prevBook, keduMonths] = await Promise.all([
        supabase
          .from('pit_settings')
          .select('year')
          .eq('company_id', companyId)
          .eq('zus_variant', 'ulga_na_start')
          .limit(1),
        buildKpirBook(companyId, y - 1).catch(() => null),
        supabase
          .from('zus_months')
          .select('month, title_code')
          .eq('company_id', companyId)
          .not('kedu_generated_at', 'is', null),
      ])
      mzp = mzpCounter({
        month,
        baseline: saved?.mzp_months_used ?? null,
        baselineUntil: saved?.mzp_used_until ?? null,
        keduMonths: (keduMonths.data ?? []) as { month: string; title_code: string | null }[],
      })
      const prevPit = prevBook?.ready ? computePitYear(prevBook) : null
      const usedUlga = saved?.title_code === '0540' || reqCode === '0540' || (ulgaRow.data ?? []).length > 0
      const kpirDefault = defaultTitleCode(s.zus_variant, s.zus_base_override)
      const adviceFor = (current: TitleCode) =>
        adviseTitleCode({
          month,
          current,
          businessStart: saved?.business_start ?? null,
          usedUlga,
          prevYear: prevPit ? { revenue: prevPit.totals.revenue, income: prevPit.totals.income } : null,
          taxForm: form,
          params: { prefBase: zp.prefBase, bigBase: zp.bigBase },
          mzpLeft: mzp?.left ?? null,
        })
      // kolejność: wybrany teraz w oknie → ostatnio wybrany (zapamiętany) → z daty rozpoczęcia → z ustawień ZUS w KPiR
      const titleCode: TitleCode = isTitleCode(reqCode)
        ? reqCode
        : isTitleCode(saved?.title_code)
          ? (saved!.title_code as TitleCode)
          : (adviceFor(kpirDefault).expected ?? kpirDefault)
      codeAdvice = adviceFor(titleCode)
      // składki społeczne liczone wg kodu tytułu (KPiR ma wariant na cały rok, a kod może zmienić się w trakcie roku)
      const variant: ZusVariant =
        titleCode === '0540' ? 'ulga_na_start' : titleCode === '0510' ? 'duzy' : 'preferencyjny'
      const override = Number(s.zus_base_override) > 0 ? Number(s.zus_base_override) : null
      const baseOverride =
        titleCode === '0590' ? override : titleCode === '0510' && override && override > zp.bigBase ? override : null
      if (titleCode === '0590') {
        if (!mzp?.verified)
          warnings.push(
            'Mały ZUS Plus: sprawdź raz w eZUS, ile miesięcy klient już wykorzystał (limit 36 w ciągu 60), i zatwierdź w sekcji „Mały ZUS Plus – wykorzystane miesiące” poniżej.',
          )
        else if (mzp.left === 0)
          warnings.push(
            'Limit 36 miesięcy Małego ZUS Plus jest wykorzystany – od tego miesiąca kod 05 10 (pełny ZUS): ZWUA z kodem 05 90 i ZUA z kodem 05 10 w ciągu 7 dni.',
          )
        else if ((mzp.left ?? 99) <= 3)
          warnings.push(
            `Mały ZUS Plus: zostało ${mzp.left} mies. razem z tym. Potem pełny ZUS (05 10) – przypomnij klientowi.`,
          )
      }
      if (titleCode === '0590' && !override) {
        const est = codeAdvice.mzp?.baseEstimate
        warnings.push(
          `Mały ZUS Plus: wpisz podstawę z rocznego rozliczenia w „KPiR i zaliczki PIT” → ustawienia („Własna podstawa”)${est ? ` – z księgi wychodzi około ${est.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2 })} zł` : ''}. Teraz przyjęto podstawę preferencyjną.`,
        )
      }
      const kpirVariant = (s.zus_variant as ZusVariant) || 'duzy'
      if (kpirVariant !== 'brak' && kpirVariant !== variant) {
        warnings.push(
          `Kwoty w pliku liczone są wg kodu ${titleCode.slice(0, 2)} ${titleCode.slice(2)}, a w „KPiR i zaliczki PIT” → ustawienia ZUS jest „${ZUS_VARIANT_LABELS[kpirVariant]}” – popraw tam, żeby zaliczki PIT i zdrowotna liczyły się z tych samych składek.`,
        )
      }
      const zus = socialZus({ variant, sickness: !!s.zus_sickness, baseOverride, accidentRate: rate ?? undefined }, zp)
      const pesel = ident?.pesel ?? null
      owner = {
        titleCode,
        social: titleCode === '0540' ? { base: 0, emerytalna: 0, rentowa: 0, chorobowa: 0, wypadkowa: 0, fp: 0 } : zus,
        health: { form, ...health },
        pesel,
        lastName: s.owner_last_name ?? ident?.lastName ?? null,
        firstName: s.owner_first_name ?? ident?.firstName ?? null,
        birthDate: s.owner_birth_date ?? (pesel ? birthDateFromPesel(pesel) : null),
        kpirAccidentRate: rate,
      }
    }
  }

  const accidentRatePct =
    Number(saved?.accident_rate) > 0 ? Number(saved!.accident_rate) : (owner?.kpirAccidentRate ?? 1.67)
  const payer = {
    nip: c.nip ?? '',
    regon: c.regon ?? null,
    shortName: c.name ?? '',
    ...(isJdg && owner
      ? { pesel: owner.pesel, lastName: owner.lastName, firstName: owner.firstName, birthDate: owner.birthDate }
      : {}),
  }

  // pracownicy i zleceniobiorcy z list płac i rachunków
  // zwolnienia lekarskie i przerwy z Kadry → Nieobecności (raport RSA, zdrowotna od wynagrodzenia chorobowego, DRA blok V)
  const sickness =
    (employees.count ?? 0) > 0
      ? await collectSickness(supabase, companyId, month)
      : { entries: [] as RsaEntry[], sickPay: [], benefits: { sickness: 0, accident: 0 } }
  const staff = hasStaff
    ? await collectRcaPersons(supabase, companyId, month, {
        accidentRatePct,
        minWage: p.minWage,
        sickPay: sickness.sickPay,
      })
    : { persons: [], warnings: [] }
  const mode: 'self' | 'employer' = isJdg && !staff.persons.length ? 'self' : 'employer'

  let self: DraSelfInput | null = null
  let employer: DraEmployerInput | null = null
  if (mode === 'self') {
    if (owner) {
      if (!owner.pesel) warnings.push(OWNER_PESEL_MISSING)
      if (hasStaff)
        warnings.push(
          'W tym miesiącu nie ma wypłat z list płac ani rachunków do umów zlecenia – plik zawiera tylko DRA właściciela.',
        )
      if (sickness.entries.length)
        warnings.push(
          'Są zwolnienia lub przerwy pracowników w tym miesiącu, ale bez wypłat – raport RSA dodaj w ePłatniku.',
        )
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
    if (!isJdg && !hasStaff)
      blockers.push('Spółka nie ma w Kadrach pracowników ani zleceniobiorców – nie ma kogo rozliczyć w DRA.')
    const persons = [...staff.persons]
    if (owner) {
      if (!owner.pesel)
        blockers.push('Wpisz PESEL właściciela – przy pracownikach właściciel rozlicza swoje składki w raporcie RCA.')
      persons.unshift(ownerRcaPerson(owner))
    }
    warnings.push(...staff.warnings)
    if (sickness.sickPay.length)
      warnings.push(
        'Wynagrodzenie chorobowe z Kadry → Nieobecności jest w podstawie zdrowotnej. Na liście płac w kwocie brutto ma być tylko wynagrodzenie za pracę, inaczej składki policzą się dwa razy.',
      )
    if (
      !saved?.pays_benefits &&
      sickness.entries.some(e => e.code.startsWith('31') || e.code === '319' || e.code === '327')
    )
      warnings.push('Zasiłki tego klienta wypłaca ZUS – w RSA są tylko okresy, bez kwot.')
    warnings.push(
      'Plik nie obejmuje wpłat dodatkowych do PPK – dopisz je w ePłatniku. Składki zleceniobiorców liczone od rachunków wystawionych w tym miesiącu; inny tytuł do ubezpieczeń, ulgi w FP i FGŚP i kod tytułu biorą się z „Dane do ZUS” w Kadrach.',
    )
    employer = {
      month,
      dueDay,
      payer,
      accidentRatePct,
      persons,
      filledOn,
      benefits: saved?.pays_benefits ? sickness.benefits : undefined,
      rsa: sickness.entries,
    }
    blockers.push(...validateEmployerInput(employer), ...validateRsa(sickness.entries))
  }

  if (owner) warnings.push(...ownerKeduNotes(month, owner.titleCode, mode !== 'self'))

  // Fundusz Pracy i FS: bez opublikowanej ustawy budżetowej stawka jest tymczasowa – plik i kwota zablokowane
  // zdrowotna na ryczałcie bez komunikatu GUS: podgląd na symulacji, plik i kwota zablokowane
  blockers.push(
    ...keduParamBlockers({
      year: y,
      ownerForm: owner ? owner.health.form : null,
      params: p,
      fpUsed: (self?.fp ?? 0) > 0 || (employer?.persons ?? []).some(x => (x.fp ?? 0) > 0),
      fpConfirmed: await fpFsConfirmed(createServiceRoleClient(), y),
    }),
  )

  return {
    c,
    self,
    employer,
    blockers,
    warnings,
    saved,
    owner,
    ident,
    codeAdvice,
    mzp,
    dueDay,
    accidentRatePct,
    isJdg,
    mode,
  }
}

export async function GET(request: NextRequest) {
  const u = await requireAccountantPanel({ permission: 'hr', module: 'hr' })
  if (u.error) return u.error
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id') ?? ''
  const month = sp.get('month') ?? ''
  if (!inScope(u.scope, companyId)) return apiError(403, 'company_forbidden')
  if (!MONTH_RE.test(month)) return apiError(400, 'invalid_period')
  const prep = await prepare(companyId, month, sp.get('title_code')).catch(readFailed)
  if (prep instanceof NextResponse) return prep
  if (!prep) return apiError(404, 'company_not_found')
  const { c, self, employer, blockers, warnings, saved, owner, dueDay, accidentRatePct, isJdg, mode } = prep
  const supabase = createServiceRoleClient()
  const { data: obligation } = await supabase
    .from('tax_obligations')
    .select('amount, due_date, sent_at, notes')
    .eq('company_id', companyId)
    .eq('month', month)
    .eq('tax_type', 'ZUS')
    .maybeSingle()

  if (sp.get('download') === '1') {
    if (blockers.length || (!self && !employer))
      return NextResponse.json({ error: blockers.join(' ') || 'Nie można utworzyć pliku' }, { status: 422 })
    const xml = self
      ? buildKedu([buildDraSelf(self)])
      : buildKedu([
          buildDraEmployer(employer!, 1),
          buildRca(employer!, 2),
          ...(employer!.rsa?.length
            ? [buildRsa({ month, payer: employer!.payer, entries: employer!.rsa, filledOn: employer!.filledOn }, 3)]
            : []),
        ])
    // podgląd w oknie („Podgląd jak w Płatniku”): sam XML, bez zapisu daty pobrania i licznika Małego ZUS Plus
    if (sp.get('preview') === '1')
      return new NextResponse(xml, {
        headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'no-store' },
      })
    // data pobrania pliku (bez oznaczania DRA jako wysłanej)
    // kod tytułu właściciela – z niego licznik Małego ZUS Plus dolicza kolejne miesiące
    await supabase.from('zus_months').upsert(
      {
        company_id: companyId,
        month,
        kedu_generated_at: new Date().toISOString(),
        ...(prep.owner ? { title_code: prep.owner.titleCode } : {}),
      },
      { onConflict: 'company_id,month' },
    )
    // PESEL-e i wynagrodzenia wychodzą z programu: ślad w Historii dostępów firmy
    await logDataExport(c.id, u.user, `Plik KEDU (ZUS) za ${month}`)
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
            rsa: (employer.rsa ?? []).map(e => ({
              name: `${e.lastName} ${e.firstName}`.trim(),
              code: e.code,
              from: e.from,
              to: e.to,
              days: e.days ?? null,
              amount: e.amount ?? null,
            })),
            pays_benefits: !!saved?.pays_benefits,
          }
        : null,
      blockers,
      warnings,
      owner_pesel: prep.ident?.pesel ?? null,
      business_start: prep.saved?.business_start ?? null,
      code_advice: prep.codeAdvice,
      mzp: prep.isJdg
        ? {
            ...(prep.mzp ?? { verified: false, usedBefore: null, left: null, fromKedu: 0 }),
            months_used: prep.saved?.mzp_months_used ?? null,
            used_until: prep.saved?.mzp_used_until ?? null,
            verified_at: prep.saved?.mzp_verified_at ?? null,
          }
        : null,
      owner_pesel_source: prep.ident?.source ? OWNER_PESEL_SOURCE_LABEL[prep.ident.source as OwnerPeselSource] : null,
      obligation: obligation
        ? { amount: Number(obligation.amount), due_date: obligation.due_date, sent_at: obligation.sent_at }
        : null,
      accident_rate: saved?.accident_rate ?? null,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

/** Krótko, co aplikacja wyliczyła sama dla osoby (do dyskretnej wzmianki w podglądzie). */
function personNotes(x: RcaPerson, month: string): string[] {
  const n: string[] = []
  if (x.source === 'właściciel') return ['składki z ustawień ZUS w KPiR, zdrowotna z księgi']
  if (x.fpRelief && x.accidentBase > 0) n.push('bez FP i FGŚP – ulga z Kadr')
  else if (x.fgsp === 0 && x.accidentBase > 0 && fpExemptByAge(x.pesel, month)) n.push('bez FP i FGŚP – wiek z PESEL')
  else if (x.fp === 0 && x.accidentBase > 0) n.push('bez FP – podstawa poniżej minimalnej')
  if (x.ppkPayer) n.push('PPK pracodawcy 1,5%')
  if (x.overAnnualCap) n.push('roczny limit podstawy emerytalnej i rentowej przekroczony – jak na liście płac')
  else if (x.pensionBase === 0 && x.health > 0 && !x.sickPay) n.push('tylko zdrowotna – inny tytuł do ubezpieczeń')
  if ((x.pensionDigit ?? '0') !== '0' || (x.disabilityDigit ?? '0') !== '0')
    n.push(`kod tytułu ${x.titleCode} ${x.pensionDigit ?? '0'} ${x.disabilityDigit ?? '0'} z Kadr`)
  if (x.idType && x.idType !== 'P') n.push(x.idType === '2' ? 'paszport zamiast PESEL' : 'dowód osobisty zamiast PESEL')
  if (x.sickPay) n.push(`wynagrodzenie chorobowe ${x.sickPay.toFixed(2).replace('.', ',')} zł tylko w zdrowotnej`)
  if (x.workTime && x.workTime.num !== x.workTime.den)
    n.push(`wymiar etatu ${x.workTime.num}/${x.workTime.den} z umowy`)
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
  const u = await requireAccountantPanel({ permission: 'hr', module: 'hr', write: true })
  if (u.error) return u.error
  const body = await request.json().catch(() => ({}))
  const companyId = String(body.company_id ?? '')
  if (!inScope(u.scope, companyId)) return apiError(403, 'company_forbidden')

  // kwota z DRA → „Składki i podatki klientów” (szkic albo od razu do klienta)
  if (body.action === 'obligation') {
    const month = String(body.month ?? '')
    if (!MONTH_RE.test(month)) return apiError(400, 'invalid_period')
    const prep = await prepare(companyId, month, typeof body.title_code === 'string' ? body.title_code : null).catch(
      readFailed,
    )
    if (prep instanceof NextResponse) return prep
    if (!prep) return apiError(404, 'company_not_found')
    if (prep.blockers.length || (!prep.self && !prep.employer))
      return NextResponse.json({ error: prep.blockers.join(' ') || 'Brak kwoty' }, { status: 422 })
    const amount = prep.self ? draTotals(prep.self).toPay : employerTotals(prep.employer!).toPay
    const sb = createServiceRoleClient()
    const { data: tpl } = await sb
      .from('tax_obligation_templates')
      .select('account_number')
      .eq('company_id', companyId)
      .eq('tax_type', 'ZUS')
      .maybeSingle()
    const r = await saveObligations({
      companyId,
      month,
      items: [
        {
          tax_type: 'ZUS',
          amount,
          due_date: dueDateFor(month, prep.dueDay, 'ZUS'),
          account_number: tpl?.account_number ?? null,
          notes: 'Kwota z deklaracji DRA (plik KEDU)',
        },
      ],
      send: body.send === true,
      userId: u.user.id,
    })
    if ('error' in r) return NextResponse.json({ error: r.error }, { status: 500 })
    return NextResponse.json({ ok: true, amount, sent: body.send === true })
  }
  if (body.action === 'pays_benefits') {
    const sb = createServiceRoleClient()
    const { error } = await sb.from('zus_client_settings').upsert(
      {
        company_id: companyId,
        pays_benefits: body.value === true,
        updated_by: u.user.id,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'company_id' },
    )
    if (error)
      return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
    return NextResponse.json({ ok: true })
  }
  if (body.action === 'title_code') {
    // ostatnio wybrany kod tytułu zapamiętuje się sam przy wyborze z listy
    if (!isTitleCode(body.title_code)) return NextResponse.json({ error: 'Nieznany kod tytułu' }, { status: 400 })
    const { error } = await createServiceRoleClient().from('zus_client_settings').upsert(
      {
        company_id: companyId,
        title_code: body.title_code,
        updated_by: u.user.id,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'company_id' },
    )
    if (error)
      return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
    return NextResponse.json({ ok: true })
  }
  if (body.action === 'mzp_estimate') {
    // szacunek z daty rozpoczęcia i przychodów z KPiR za kolejne lata (lata bez ksiąg w MiSK = bez danych)
    const month = String(body.month ?? '')
    if (!MONTH_RE.test(month)) return apiError(400, 'invalid_period')
    const sb = createServiceRoleClient()
    const [set, ulga] = await Promise.all([
      sb.from('zus_client_settings').select('business_start, title_code').eq('company_id', companyId).maybeSingle(),
      sb.from('pit_settings').select('year').eq('company_id', companyId).eq('zus_variant', 'ulga_na_start').limit(1),
    ])
    const st = (set.data ?? null) as { business_start?: string | null; title_code?: string | null } | null
    const upTo = shiftMonthStr(month, -1)
    const lastYear = Number(upTo.slice(0, 4)) - 1
    const firstYear = Math.max(2019, st?.business_start ? Number(st.business_start.slice(0, 4)) : 2019, lastYear - 5)
    const revenueByYear: Record<number, number | null> = {}
    for (let yy = firstYear; yy <= lastYear; yy++) {
      const book = await buildKpirBook(companyId, yy).catch(() => null)
      revenueByYear[yy] =
        book?.ready && book.months.some(m => m.revenue || m.costs) ? computePitYear(book).totals.revenue : null
    }
    const est = estimateMzpMonths({
      businessStart: st?.business_start ?? null,
      usedUlga: st?.title_code === '0540' || (ulga.data ?? []).length > 0,
      revenueByYear,
      upTo,
    })
    return NextResponse.json({ ok: true, estimate: est, until: upTo })
  }
  if (body.action === 'mzp_verify') {
    // stan wg eZUS zatwierdzony przez księgową – można poprawić w każdej chwili
    const n = Number(body.months_used)
    const until = String(body.until ?? '')
    if (!Number.isInteger(n) || n < 0 || n > 60)
      return NextResponse.json({ error: 'Liczba miesięcy 0–60' }, { status: 400 })
    if (!MONTH_RE.test(until)) return NextResponse.json({ error: 'Podaj miesiąc, na który jest stan' }, { status: 400 })
    const { error } = await createServiceRoleClient().from('zus_client_settings').upsert(
      {
        company_id: companyId,
        mzp_months_used: n,
        mzp_used_until: until,
        mzp_verified_at: new Date().toISOString(),
        mzp_verified_by: u.user.id,
        updated_by: u.user.id,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'company_id' },
    )
    if (error)
      return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
    return NextResponse.json({ ok: true })
  }
  if (body.action === 'business_start' || body.action === 'business_start_lookup') {
    let value: string | null = null
    if (body.action === 'business_start_lookup') {
      const sb = createServiceRoleClient()
      const { data: co } = await sb.from('companies').select('nip').eq('id', companyId).maybeSingle()
      const r = await lookupCompanyByNip((co as { nip?: string | null } | null)?.nip ?? null)
      value = r.ok ? (r.data.startDate ?? null) : null
      if (!value)
        return NextResponse.json(
          { error: 'CEIDG nie podał daty rozpoczęcia działalności – wpisz ją ręcznie.' },
          { status: 404 },
        )
    } else {
      value = String(body.value ?? '').trim() || null
      if (value && !(/^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value))))
        return apiError(400, 'invalid_date')
    }
    const { error } = await createServiceRoleClient()
      .from('zus_client_settings')
      .upsert(
        { company_id: companyId, business_start: value, updated_by: u.user.id, updated_at: new Date().toISOString() },
        { onConflict: 'company_id' },
      )
    if (error)
      return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
    return NextResponse.json({ ok: true, business_start: value })
  }
  const pesel = String(body.owner_pesel ?? '').replace(/\D/g, '')
  if (pesel && !(pesel.length === 11 && peselChecksumOk(pesel)))
    return NextResponse.json({ error: 'Błędny PESEL' }, { status: 400 })
  const code = body.title_code ?? null
  if (code !== null && !isTitleCode(code)) return NextResponse.json({ error: 'Nieznany kod tytułu' }, { status: 400 })
  const rateRaw =
    body.accident_rate === null || body.accident_rate === undefined || body.accident_rate === ''
      ? null
      : Number(String(body.accident_rate).replace(',', '.'))
  if (rateRaw !== null && !(rateRaw > 0 && rateRaw < 10))
    return NextResponse.json({ error: 'Stopa wypadkowa musi być między 0 a 10%' }, { status: 400 })
  const supabase = createServiceRoleClient()
  const { error } = await supabase.from('zus_client_settings').upsert(
    {
      company_id: companyId,
      owner_pesel: pesel || null,
      title_code: code,
      accident_rate: rateRaw === null ? null : Math.round(rateRaw * 100) / 100,
      updated_by: u.user.id,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'company_id' },
  )
  if (error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  return NextResponse.json({ ok: true })
}
