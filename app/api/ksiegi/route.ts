import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { isAccountantFor } from '@/lib/tax/access'
import { buildKpirBook, isMissingTable, DEFAULT_PIT_SETTINGS } from '@/lib/kpir/book'
import { computePitYear } from '@/lib/kpir/settlement'
import { peselChecksumOk } from '@/lib/hr/pesel'
import { resolveOwnerIdentity } from '@/lib/zus/owner-pesel'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { isRyczaltKind } from '@/lib/ryczalt/book-split'
import { parsePartyInput } from '@/lib/ryczalt/party-input'
import { isRyczaltSubject, RYCZALT_RELATED_FROM_YEAR, type DecisionValue } from '@/lib/ryczalt/pkt4'
import { legalRule } from '@/lib/legal/rules'
import { loadDecisionHistory, recordDecision, ruleHistory } from '@/lib/decisions/store'
import { ryczaltSameDayConfidence, RYCZ_SAME_DAY_RULE } from '@/lib/decisions/ryczalt-confidence'
import { todayInCountry } from '@/lib/today'

export const maxDuration = 60
export const dynamic = 'force-dynamic'

const MISSING_SQL = 'Najpierw uruchom skrypt SQL 041-ksiegi-pit.sql w Supabase (tabele ksiąg nie istnieją).'

function yearOf(v: unknown) {
  const y = Number(v)
  return Number.isInteger(y) && y >= 2020 && y <= 2100 ? y : null
}

/**
 * GET /api/ksiegi?company_id&year
 * Księga (KPiR albo ewidencja przychodów), sumy miesięcy, ustawienia PIT i zaliczki narastająco.
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const year = yearOf(sp.get('year') ?? new Date().getFullYear())
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  if (g.error) return g.error
  if (!year) return apiError(400, 'invalid_year')
  try {
    const book = await buildKpirBook(companyId!, year)
    const pit = computePitYear(book)
    // PESEL właściciela JDG (tylko dla księgowej) – to samo miejsce, z którego bierze go plik KEDU w „ZUS klientów”
    let ownerPesel: string | null = null
    if (isAccountantFor(g.access) && (!book.company.legal_form || book.company.legal_form === 'jdg')) {
      const sb = createServiceRoleClient()
      const { data: z } = await sb
        .from('zus_client_settings')
        .select('owner_pesel')
        .eq('company_id', companyId!)
        .maybeSingle()
      ownerPesel = (
        await resolveOwnerIdentity(
          sb,
          { id: companyId!, nip: book.company.nip ?? null },
          (z as { owner_pesel?: string | null } | null)?.owner_pesel,
        )
      ).pesel
    }
    // ryczałt od 2027 r.: dziennik zmian listy podmiotów powiązanych (kto, kiedy, co)
    let relatedHistory: unknown[] = []
    if (book.ryczalt) {
      const { data: h } = await createServiceRoleClient()
        .from('ryczalt_related_party_history')
        .select('id, party_id, action, before, after, changed_by, changed_at')
        .eq('company_id', companyId!)
        .order('changed_at', { ascending: false })
        .limit(100)
      relatedHistory = h ?? []
    }
    // decyzje księgowej (Zatwierdź / Popraw / Odrzuć / Do konsultacji) – historia z uzasadnieniami
    const decisionHistory = book.ryczalt
      ? await loadDecisionHistory(createServiceRoleClient(), companyId!, 'ryczalt', book.year)
      : []
    // pewność propozycji skalibrowana z jakości źródła, kompletności danych i historii decyzji (nie z deklaracji modelu)
    if (book.ryczalt?.proposals.length) {
      const hist = await ruleHistory(createServiceRoleClient(), 'ryczalt', RYCZ_SAME_DAY_RULE)
      const today = todayInCountry()
      for (const p of book.ryczalt.proposals) {
        const cal = ryczaltSameDayConfidence(hist, today, p.amounts.above)
        Object.assign(p, { confidence: cal.label, calibration: cal })
      }
    }
    return NextResponse.json(
      {
        ...book,
        pit,
        owner_pesel: ownerPesel,
        canEdit: isAccountantFor(g.access),
        related_history: relatedHistory,
        decision_history: decisionHistory,
      },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

const SETTINGS_FIELDS = [
  'zus_variant',
  'zus_sickness',
  'zus_base_override',
  'zus_accident_rate',
  'zus_deduct',
  'settlement_period',
  'income_share',
  'loss_deduction',
  'ryczalt_default_rate',
  'ryczalt_default_kind',
  'ryczalt_default_subject',
  'kasowy_pit',
  'inventory_start',
  'inventory_end',
  'owner_first_name',
  'owner_last_name',
  'owner_birth_date',
  'tax_office_code',
] as const

const AMOUNT_FIELDS = ['k7', 'k8', 'k10', 'k11', 'k12', 'k13', 'k15', 'k16'] as const

function cleanAmount(v: unknown): number {
  const n = Number(
    String(v ?? '')
      .replace(/\s/g, '')
      .replace(',', '.'),
  )
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0
}

/**
 * POST { company_id, year, action, ... }
 * - settings: { settings: {...} } ustawienia PIT na rok
 * - add_entry: { entry: {...} } zapis ręczny w KPiR / ewidencji
 * - delete_entry: { id }
 * - override: { source_key, excluded?, ryczalt_rate? } wyłączenie zapisu albo stawka ryczałtu
 * - add_inventory: { inventory_date, amount, note } spis z natury w ciągu roku
 * - delete_inventory: { id }
 * Zmiany w księgach robi księgowa.
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const companyId: string | undefined = body.company_id
  const g = await requireCompanyAccess(companyId, { permission: 'finance', write: true })
  if (g.error) return g.error
  if (!isAccountantFor(g.access)) return apiError(403, 'books_by_accountant')
  const supabase = createServiceRoleClient()
  const userId = g.access.user.id
  const now = new Date().toISOString()
  const fail = (err: { code?: string; message?: string } | null) =>
    NextResponse.json(
      { error: isMissingTable(err) ? MISSING_SQL : safeErrorText(err?.message) || 'Nie udało się zapisać' },
      { status: isMissingTable(err) ? 409 : 500 },
    )

  switch (body.action) {
    case 'settings': {
      const year = yearOf(body.year)
      if (!year) return apiError(400, 'invalid_year')
      const src = (body.settings ?? {}) as Record<string, unknown>
      const row: Record<string, unknown> = {
        ...DEFAULT_PIT_SETTINGS(companyId!, year),
        updated_at: now,
        updated_by: userId,
      }
      for (const f of SETTINGS_FIELDS) if (f in src) row[f] = src[f] === '' ? null : src[f]
      if (!['duzy', 'preferencyjny', 'ulga_na_start', 'brak'].includes(String(row.zus_variant)))
        row.zus_variant = 'duzy'
      if (!['monthly', 'quarterly'].includes(String(row.settlement_period))) row.settlement_period = 'monthly'
      if ('ryczalt_default_kind' in row && row.ryczalt_default_kind != null && !isRyczaltKind(row.ryczalt_default_kind))
        return NextResponse.json({ error: 'Nieznany rodzaj przychodu' }, { status: 400 })
      if (
        'ryczalt_default_subject' in row &&
        row.ryczalt_default_subject != null &&
        !isRyczaltSubject(row.ryczalt_default_subject)
      )
        return NextResponse.json({ error: 'Nieznany przedmiot umowy' }, { status: 400 })
      for (const f of [
        'zus_base_override',
        'zus_accident_rate',
        'ryczalt_default_rate',
        'inventory_start',
        'inventory_end',
      ] as const) {
        if (row[f] != null) row[f] = cleanAmount(row[f])
      }
      row.income_share = Math.min(100, Math.max(0, cleanAmount(row.income_share ?? 100))) || 100
      row.loss_deduction = Math.max(0, cleanAmount(row.loss_deduction))
      if (row.owner_birth_date && !/^\d{4}-\d{2}-\d{2}$/.test(String(row.owner_birth_date))) row.owner_birth_date = null
      if (row.tax_office_code && !/^\d{4}$/.test(String(row.tax_office_code))) {
        return NextResponse.json({ error: 'Kod urzędu skarbowego to 4 cyfry' }, { status: 400 })
      }
      const { error } = await supabase.from('pit_settings').upsert(row, { onConflict: 'company_id,year' })
      if (error) return fail(error)
      return NextResponse.json({ ok: true })
    }
    case 'add_entry': {
      const e = (body.entry ?? {}) as Record<string, unknown>
      const date = String(e.entry_date ?? '')
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date))
        return NextResponse.json({ error: 'Podaj datę zdarzenia' }, { status: 400 })
      if (!String(e.doc_number ?? '').trim()) return NextResponse.json({ error: 'Podaj numer dowodu' }, { status: 400 })
      if (!String(e.description ?? '').trim())
        return NextResponse.json({ error: 'Podaj opis zdarzenia' }, { status: 400 })
      const row: Record<string, unknown> = {
        company_id: companyId,
        entry_date: date,
        doc_number: String(e.doc_number).trim().slice(0, 256),
        ksef_number: String(e.ksef_number ?? '').trim() || null,
        counterparty_nip: String(e.counterparty_nip ?? '').replace(/[\s-]/g, '') || null,
        counterparty_country:
          String(e.counterparty_country ?? '')
            .trim()
            .toUpperCase()
            .slice(0, 2) || null,
        counterparty_name:
          String(e.counterparty_name ?? '')
            .trim()
            .slice(0, 256) || null,
        counterparty_address:
          String(e.counterparty_address ?? '')
            .trim()
            .slice(0, 256) || null,
        description: String(e.description).trim().slice(0, 256),
        k16_desc: String(e.k16_desc ?? '').trim() || null,
        notes:
          String(e.notes ?? '')
            .trim()
            .slice(0, 256) || null,
        ryczalt_rate: e.ryczalt_rate === '' || e.ryczalt_rate == null ? null : cleanAmount(e.ryczalt_rate),
        created_by: userId,
      }
      for (const f of AMOUNT_FIELDS) row[f] = cleanAmount(e[f])
      if (!AMOUNT_FIELDS.some(f => row[f]))
        return NextResponse.json({ error: 'Wpisz kwotę w co najmniej jednej kolumnie' }, { status: 400 })
      const { data, error } = await supabase.from('kpir_entries').insert(row).select('id').single()
      if (error) return fail(error)
      return NextResponse.json({ ok: true, id: data.id })
    }
    case 'delete_entry': {
      const { error } = await supabase
        .from('kpir_entries')
        .delete()
        .eq('id', String(body.id ?? ''))
        .eq('company_id', companyId!)
      if (error) return fail(error)
      return NextResponse.json({ ok: true })
    }
    case 'override': {
      const key = String(body.source_key ?? '')
      if (!/^(sale|ksefs|ksefz|doc|pay|dep|man):[\w-]+$/.test(key))
        return NextResponse.json({ error: 'Nieprawidłowy zapis' }, { status: 400 })
      const row: Record<string, unknown> = {
        company_id: companyId,
        source_key: key,
        updated_at: now,
        updated_by: userId,
      }
      // zmieniamy tylko przesłane pola – zmiana przedmiotu umowy nie może „utrwalić” stawki domyślnej jako ręcznej
      if ('excluded' in body) row.excluded = !!body.excluded
      if ('ryczalt_rate' in body)
        row.ryczalt_rate = body.ryczalt_rate === '' || body.ryczalt_rate == null ? null : cleanAmount(body.ryczalt_rate)
      if ('ryczalt_subject' in body) {
        if (body.ryczalt_subject != null && body.ryczalt_subject !== '' && !isRyczaltSubject(body.ryczalt_subject))
          return NextResponse.json({ error: 'Nieznany przedmiot umowy' }, { status: 400 })
        row.ryczalt_subject = body.ryczalt_subject || null
      }
      if ('ryczalt_revenue_date' in body) {
        const d = body.ryczalt_revenue_date
        const realDate = (v: unknown) =>
          typeof v === 'string' &&
          /^\d{4}-\d{2}-\d{2}$/.test(v) &&
          !isNaN(Date.parse(v)) &&
          new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v
        if (d != null && d !== '' && (!realDate(d) || d < '2000'))
          return NextResponse.json({ error: 'Nieprawidłowa data przychodu' }, { status: 400 })
        row.ryczalt_revenue_date = d || null
      }
      // ryczałt od 2027 r.: rodzaj przychodu i ręczne oznaczenie podmiotu powiązanego (tylko gdy przesłane)
      if ('ryczalt_kind' in body) {
        if (body.ryczalt_kind != null && body.ryczalt_kind !== '' && !isRyczaltKind(body.ryczalt_kind))
          return NextResponse.json({ error: 'Nieznany rodzaj przychodu' }, { status: 400 })
        row.ryczalt_kind = body.ryczalt_kind || null
      }
      if ('ryczalt_related' in body)
        row.ryczalt_related = typeof body.ryczalt_related === 'boolean' ? body.ryczalt_related : null
      const { error } = await supabase.from('kpir_overrides').upsert(row, { onConflict: 'company_id,source_key' })
      if (error) return fail(error)
      return NextResponse.json({ ok: true })
    }
    case 'ryczalt_decision': {
      // decyzja księgowej dla propozycji (np. przychody z tego samego dnia ponad próg); zapis tylko dopisywany
      const year = yearOf(body.year)
      if (!year || year < RYCZALT_RELATED_FROM_YEAR) return apiError(400, 'invalid_year')
      const decision = String(body.decision ?? '') as DecisionValue
      if (!['zatwierdz', 'popraw', 'odrzuc', 'konsultacja'].includes(decision))
        return NextResponse.json({ error: 'Nieznana decyzja' }, { status: 400 })
      const justification = String(body.justification ?? '')
        .trim()
        .slice(0, 2000)
      if (decision !== 'zatwierdz' && justification.length < 5)
        return NextResponse.json(
          { error: 'Napisz uzasadnienie (np. skąd znasz kolejność wpłat albo o co zapytać)' },
          { status: 400 },
        )
      const order = body.order === 'powiazane_najpierw' || body.order === 'niepowiazane_najpierw' ? body.order : null
      if (decision === 'popraw' && !order)
        return NextResponse.json({ error: 'Wskaż, która grupa przychodów była pierwsza' }, { status: 400 })
      const book = await buildKpirBook(companyId!, year)
      const prop = book.ryczalt?.proposals.find(p => p.key === String(body.proposal_key ?? ''))
      if (!prop) return NextResponse.json({ error: 'Tej propozycji już nie ma – odśwież księgi' }, { status: 409 })
      // decyzja dotyczy tego, co księgowa widziała: dane zmieniły się w międzyczasie → odśwież i zdecyduj ponownie
      if (String(body.fingerprint ?? '') !== prop.fingerprint)
        return NextResponse.json(
          { error: 'Dane tej propozycji zmieniły się od wczytania – odśwież księgi i zdecyduj ponownie' },
          { status: 409 },
        )
      const rule = legalRule('RYCZ-JEDNOCZESNE-PROPORCJA')
      const cal = ryczaltSameDayConfidence(
        await ruleHistory(supabase, 'ryczalt', RYCZ_SAME_DAY_RULE),
        todayInCountry(),
        prop.amounts.above,
      )
      const saved = await recordDecision(supabase, {
        companyId: companyId!,
        area: 'ryczalt',
        year,
        proposalKey: prop.key,
        fingerprint: prop.fingerprint,
        caseType: 'ryczalt_przychody_jednoczesne',
        documentType: 'ewidencja_przychodow',
        documentRef: prop.entryIds.join(',').slice(0, 300),
        businessContext: { date: prop.date, source: prop.source, amounts: prop.amounts, entries: prop.entryIds },
        ai: {
          proposal: prop.proposal,
          argument: prop.argument,
          legalBasis: prop.legalBasis,
          lawVersion: rule ? `stan prawny od ${rule.effectiveFrom}, sprawdzono ${rule.checkedAt}` : null,
          confidenceLabel: cal.label,
          confidence: cal.score,
          doubts: prop.doubts,
          modelVersion: 'reguła programu',
          ruleCode: rule?.id ?? 'RYCZ-JEDNOCZESNE-PROPORCJA',
          ruleVersion: rule?.version ?? null,
          extra: { amounts: prop.amounts, calibration: { factors: cal.factors, caps: cal.caps } },
        },
        decision,
        correction: order ? { order } : null,
        justification: justification || null,
        scope: body.scope === 'firma' ? 'firma' : 'dokument',
        exceptions: typeof body.exceptions === 'string' ? body.exceptions : null,
        decidedBy: userId,
      })
      if (!saved.ok)
        return saved.pg ? fail(saved.pg) : NextResponse.json({ error: saved.error }, { status: saved.status })
      return NextResponse.json({ ok: true })
    }
    case 'related_party_save': {
      // podmiot powiązany (ryczałt od 2027 r.): nowy okres albo zmiana istniejącego; historia zapisuje się sama
      const p = (body.party ?? {}) as Record<string, unknown>
      const parsed = parsePartyInput(p)
      if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
      const fields = { ...parsed.fields, updated_by: userId, updated_at: now }
      const id = String(p.id ?? '')
      const { error } = id
        ? await supabase
            .from('ryczalt_related_parties')
            .update(fields)
            .eq('id', id)
            .eq('company_id', companyId!)
            .is('removed_at', null)
        : await supabase
            .from('ryczalt_related_parties')
            .insert({ ...fields, company_id: companyId, created_by: userId })
      if (error) return fail(error)
      return NextResponse.json({ ok: true })
    }
    case 'related_party_remove': {
      const { error } = await supabase
        .from('ryczalt_related_parties')
        .update({ removed_at: now, removed_by: userId })
        .eq('id', String(body.id ?? ''))
        .eq('company_id', companyId!)
        .is('removed_at', null)
      if (error) return fail(error)
      return NextResponse.json({ ok: true })
    }
    case 'add_inventory': {
      const date = String(body.inventory_date ?? '')
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: 'Podaj datę spisu' }, { status: 400 })
      const { error } = await supabase.from('kpir_inventories').insert({
        company_id: companyId,
        inventory_date: date,
        amount: cleanAmount(body.amount),
        note: String(body.note ?? '').trim() || null,
        created_by: userId,
      })
      if (error) return fail(error)
      return NextResponse.json({ ok: true })
    }
    case 'delete_inventory': {
      const { error } = await supabase
        .from('kpir_inventories')
        .delete()
        .eq('id', String(body.id ?? ''))
        .eq('company_id', companyId!)
      if (error) return fail(error)
      return NextResponse.json({ ok: true })
    }
    default:
      return apiError(400, 'unknown_action')
  }
}
