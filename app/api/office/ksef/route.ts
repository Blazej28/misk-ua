import { NextResponse } from 'next/server'
import { requireAccountantPanel } from '@/lib/auth/company-access'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getEffectiveKsefOfficeFeatures } from '@/lib/ksef/office-features-server'
import { ksefLinkStatus, type KsefCredInput, type KsefRunInput } from '@/lib/ksef/office-status-core'
import { todayInPoland } from '@/lib/ksef/token-expiry-core'
import { lastCategoryBySeller, normalizeNip, type BookingHint } from '@/lib/ksef/booking-hints'
import { accountingScope } from '@/lib/tax-forms'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { allRows, chunks, fetchAll, rowsIn } from '@/lib/supabase/fetch-all'

export const dynamic = 'force-dynamic'

type Row = Record<string, unknown>

/**
 * GET /api/office/ksef — Panel biura → „KSeF klientów”:
 *  - clients: stan połączenia z KSeF każdej firmy (token, ważność, ostatnie pobieranie) + liczniki faktur,
 *  - invoices: niezaksięgowane faktury zakupowe z KSeF wszystkich klientów z podpowiedzią kategorii
 *    (pamięć dostawcy), gdy funkcja „Do zaksięgowania” jest włączona.
 * Funkcje można wyłączyć w /nimda/funkcje-ksef (lib/ksef/office-features.ts).
 */
export async function GET() {
  const u = await requireAccountantPanel({ permission: 'ksef' })
  if (u.error) return u.error
  const db = createServiceRoleClient()
  // Superadmin wyłącza dla wszystkich, księgowa u siebie (KSeF klientów → „Ustawienia”)
  const { global, mine, effective: features } = await getEffectiveKsefOfficeFeatures(db, u.user.id)
  if (!features.status && !features.unbooked)
    return NextResponse.json({ features, global, mine, clients: [], invoices: [] })

  const cq = () =>
    db
      .from('companies')
      .select('id, name, nip, legal_form, tax_form, accounting_records, vat_payer')
      .is('deleted_at', null)
  const { data: found, error } = u.scope
    ? await rowsIn(u.scope, part => cq().in('id', part))
    : await allRows(cq().eq('is_demo', false))
  const companies = found && [...found].sort((a, b) => String(a.name).localeCompare(String(b.name), 'pl'))
  if (error)
    return NextResponse.json({ error: safeErrorText(error.message) }, { status: safeErrorStatus(error.message) })
  const ids = (companies ?? []).map(c => String(c.id))

  // Supabase oddaje najwyżej 1000 wierszy, a długa lista id psuje adres zapytania: porcje firm i wszystkie strony
  const perCompany = async (
    build: (
      part: string[],
      from: number,
      to: number,
    ) => PromiseLike<{ data: Row[] | null; error: { message: string } | null }>,
  ): Promise<Row[]> => {
    const out: Row[] = []
    for (const part of chunks(ids, 150)) out.push(...(await fetchAll<Row>((from, to) => build(part, from, to))))
    return out
  }

  let tokens: Row[], accRows: Row[], integ: Row[], open: Row[]
  try {
    ;[tokens, accRows, integ, open] = await Promise.all([
      perCompany((part, from, to) =>
        db
          .from('ksef_credentials')
          .select('id, company_id, kind, can_read, can_write, valid_until, last_error')
          .in('kind', ['company_token', 'user_token'])
          .in('company_id', part)
          .is('revoked_at', null)
          .order('id')
          .range(from, to),
      ),
      perCompany((part, from, to) =>
        db
          .from('company_users')
          .select('id, company_id, user_id')
          .in('company_id', part)
          .eq('role', 'accountant')
          .order('id')
          .range(from, to),
      ),
      // Ostatnie pobieranie: jeden wiersz na firmę (to samo, co pokazuje Integracje → KSeF)
      perCompany((part, from, to) =>
        db
          .from('ksef_integrations')
          .select('company_id, last_auto_sync_at, last_auto_sync_status, last_auto_sync_message, last_sync_at')
          .in('company_id', part)
          .order('company_id')
          .range(from, to),
      ),
      perCompany((part, from, to) =>
        db
          .from('ksef_imported_invoices')
          .select('id, company_id, booking_type, review_status')
          .in('company_id', part)
          .eq('subject_type', 'Subject2')
          .is('private_status', null)
          .is('not_mine_at', null)
          .or('booking_type.eq.none,review_status.eq.to_clarify')
          .not('review_status', 'in', '(rejected,hidden)')
          .order('id')
          .range(from, to),
      ),
    ])
  } catch (e) {
    return NextResponse.json(
      { error: safeErrorText((e as Error).message) },
      { status: safeErrorStatus((e as Error).message) },
    )
  }

  // Certyfikaty księgowych (ze zgodą na pobieranie) – dostęp do firmy wg ostatniego sprawdzenia w KSeF
  const accByCompany = new Map<string, string[]>()
  for (const r of accRows) {
    const list = accByCompany.get(String(r.company_id)) ?? []
    list.push(String(r.user_id))
    accByCompany.set(String(r.company_id), list)
  }
  const accIds = [...new Set([...accByCompany.values()].flat())]
  const certs: Row[] = []
  for (const part of chunks(accIds, 150))
    certs.push(
      ...((
        await db
          .from('ksef_credentials')
          .select('user_id, valid_until, company_checks')
          .eq('kind', 'accountant_cert')
          .in('user_id', part)
          .not('consent_at', 'is', null)
          .is('revoked_at', null)
          .limit(1000)
      ).data ?? []),
    )

  const creds = new Map<string, KsefCredInput[]>()
  const add = (cid: string, c: KsefCredInput) => creds.set(cid, [...(creds.get(cid) ?? []), c])
  for (const t of tokens)
    add(String(t.company_id), {
      kind: t.kind as KsefCredInput['kind'],
      can_read: !!t.can_read,
      can_write: !!t.can_write,
      valid_until: (t.valid_until as string | null) ?? null,
      last_error: (t.last_error as string | null) ?? null,
    })
  for (const cid of ids) {
    for (const userId of accByCompany.get(cid) ?? []) {
      for (const c of certs.filter(x => String(x.user_id) === userId)) {
        const chk = ((c.company_checks ?? {}) as Record<string, { read?: boolean; write?: boolean; error?: string }>)[
          cid
        ]
        if (!chk || chk.error || !chk.read) continue
        add(cid, {
          kind: 'accountant_cert',
          can_read: true,
          can_write: !!chk.write,
          valid_until: (c.valid_until as string | null) ?? null,
        })
      }
    }
  }
  const lastRun = new Map<string, KsefRunInput>()
  for (const r of integ) {
    const at = (r.last_auto_sync_at as string | null) ?? (r.last_sync_at as string | null)
    if (!at || !r.last_auto_sync_status) continue
    lastRun.set(String(r.company_id), {
      status: String(r.last_auto_sync_status),
      started_at: at,
      message: (r.last_auto_sync_message as string | null) ?? null,
    })
  }
  const unbooked = new Map<string, number>()
  const clarify = new Map<string, number>()
  for (const r of open) {
    const cid = String(r.company_id)
    if (r.booking_type === 'none') unbooked.set(cid, (unbooked.get(cid) ?? 0) + 1)
    if (r.review_status === 'to_clarify') clarify.set(cid, (clarify.get(cid) ?? 0) + 1)
  }

  // Odpowiedzi klientów na „Nie znam tej faktury” (kolumny z migracji 422; przed nią – zero)
  const answered = new Map<string, number>()
  const waiting = new Map<string, number>()
  const asked = await perCompany((part, from, to) =>
    db
      .from('ksef_imported_invoices')
      .select('id, company_id, client_answer_at')
      .in('company_id', part)
      .eq('review_status', 'to_clarify')
      .not('client_question_at', 'is', null)
      .order('id')
      .range(from, to),
  ).catch(() => [] as Row[])
  for (const r of asked) {
    const m = r.client_answer_at ? answered : waiting
    m.set(String(r.company_id), (m.get(String(r.company_id)) ?? 0) + 1)
  }

  // „To nie moja faktura”: zgłoszenia klientów czekające na potwierdzenie księgowej
  const notMine = new Map<string, number>()
  const reported = await perCompany((part, from, to) =>
    db
      .from('ksef_imported_invoices')
      .select('id, company_id')
      .in('company_id', part)
      .not('not_mine_at', 'is', null)
      .is('not_mine_confirmed_at', null)
      .order('id')
      .range(from, to),
  ).catch(() => [] as Row[])
  for (const r of reported) notMine.set(String(r.company_id), (notMine.get(String(r.company_id)) ?? 0) + 1)

  const today = todayInPoland()
  const pelna = new Map<string, boolean>()
  const clients = (companies ?? []).map(c => {
    const cid = String(c.id)
    const scope = accountingScope(c)
    pelna.set(cid, scope.known && scope.pelna)
    return {
      id: cid,
      name: c.name as string,
      nip: (c.nip as string | null) ?? null,
      pelna: scope.known && scope.pelna,
      status: features.status ? ksefLinkStatus(creds.get(cid) ?? [], lastRun.get(cid) ?? null, today) : null,
      unbooked: unbooked.get(cid) ?? 0,
      to_clarify: clarify.get(cid) ?? 0,
      client_answered: answered.get(cid) ?? 0,
      client_waiting: waiting.get(cid) ?? 0,
      not_mine: notMine.get(cid) ?? 0,
    }
  })

  let invoices: Row[] = []
  let truncated = false
  if (features.unbooked) {
    const MAX_INVOICES = 1000
    try {
      for (const part of chunks(ids, 150)) {
        const { data: inv, error: invErr } = await db
          .from('ksef_imported_invoices')
          .select(
            'id, company_id, ksef_number, invoice_number, issue_date, acquisition_date, seller_nip, seller_name, net_amount, vat_amount, gross_amount, currency, review_status, own_check',
          )
          .in('company_id', part)
          .eq('subject_type', 'Subject2')
          .eq('booking_type', 'none')
          .is('private_status', null)
          .not('review_status', 'in', '(rejected,hidden)')
          .order('issue_date', { ascending: false })
          .limit(MAX_INVOICES)
        if (invErr) throw new Error(invErr.message)
        if ((inv ?? []).length >= MAX_INVOICES) truncated = true
        invoices.push(...((inv ?? []) as Row[]))
      }
    } catch (e) {
      return NextResponse.json(
        { error: safeErrorText((e as Error).message) },
        { status: safeErrorStatus((e as Error).message) },
      )
    }
    invoices.sort((a, b) => String(b.issue_date ?? '').localeCompare(String(a.issue_date ?? '')))
    if (invoices.length > MAX_INVOICES) {
      truncated = true
      invoices = invoices.slice(0, MAX_INVOICES)
    }
    // Pamięć dostawcy: ostatnia kategoria KPiR zakupu od tego NIP-u w tej samej firmie (firmy z pełną
    // księgowością księgują na konta – bez podpowiedzi)
    const nipsByCompany = new Map<string, Set<string>>()
    for (const i of invoices) {
      const cid = String(i.company_id)
      const nip = normalizeNip(i.seller_nip as string | null)
      if (pelna.get(cid) || nip.length < 8) continue
      nipsByCompany.set(cid, (nipsByCompany.get(cid) ?? new Set()).add(nip))
    }
    const hints = new Map<string, Record<string, BookingHint>>()
    const jobs = [...nipsByCompany].flatMap(([cid, set]) => chunks([...set], 100).map(n => [cid, n] as const))
    for (const batch of chunks(jobs, 10))
      await Promise.all(
        batch.map(async ([cid, nips]) => {
          const { data: booked } = await db
            .from('ksef_imported_invoices')
            .select('seller_nip, kpir_category, issue_date')
            .eq('company_id', cid)
            .eq('subject_type', 'Subject2')
            .eq('booking_type', 'cost')
            .not('kpir_category', 'is', null)
            .in('seller_nip', nips)
            .order('issue_date', { ascending: false })
            .limit(1000)
          const found = lastCategoryBySeller(
            ((booked ?? []) as Row[]).map(b => ({
              seller_nip: b.seller_nip as string | null,
              kpir_category: b.kpir_category as string | null,
            })),
          )
          hints.set(cid, { ...(hints.get(cid) ?? {}), ...found })
        }),
      )
    const names = new Map(clients.map(c => [c.id, c.name]))
    invoices = invoices.map(i => {
      const cid = String(i.company_id)
      const h = pelna.get(cid) ? null : (hints.get(cid)?.[normalizeNip(i.seller_nip as string | null)] ?? null)
      return {
        ...i,
        company_name: names.get(cid) ?? '',
        pelna: !!pelna.get(cid),
        hint: h ? h.kpir_category : null,
        hint_count: h ? h.count : 0,
      }
    })
  }

  return NextResponse.json({ features, global, mine, clients, invoices, truncated, today })
}
