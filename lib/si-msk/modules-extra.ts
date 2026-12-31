import { APP_LOCALE } from '@/lib/country'
import type { SupabaseClient } from '@supabase/supabase-js'
import { todayInPoland } from '@/lib/insurance/reminders'
import { escapeData } from '@/lib/si-msk/scope'
import { bankVisibility } from '@/lib/bank/accountant-visibility'
import { loadWarehouse } from '@/lib/warehouse/store'
import { loadCostingSettings } from '@/lib/invoicing/costing-store'
import { loadMaterialsData, materialsMissing } from '@/lib/invoicing/materials-store'
import { formatConsumption, formatOfferDetail, type OfferDetailContext } from '@/lib/si-msk/offers-detail'
import { allRows } from '@/lib/supabase/fetch-all'

/**
 * Dalsze moduły narzędzia dane_modulu: magazyn, sprzedaż netto/brutto, oferty, kaucje, faktury cykliczne, bank.
 * Zawsze jedna firma z sesji; same podsumowania i listy potrzebne do odpowiedzi (bez pełnych numerów rachunków).
 */

type Row = Record<string, unknown>
const s = (v: unknown) => escapeData(v ?? '').trim()
const n = (v: unknown) => Number(v) || 0
const money = (v: number, cur = 'UAH') =>
  `${v.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur || 'UAH'}`
const qty = (v: number) => v.toLocaleString(APP_LOCALE, { maximumFractionDigits: 3 })
const date = (v: unknown) => (typeof v === 'string' && v ? v.slice(0, 10).split('-').reverse().join('.') : '—')
const has = (q: string | null | undefined, ...fields: unknown[]) => {
  const t = (q ?? '').trim().toLowerCase()
  return (
    !t ||
    fields.some(f =>
      String(f ?? '')
        .toLowerCase()
        .includes(t),
    )
  )
}

export async function warehouseData(sb: SupabaseClient, companyId: string, q: string | null): Promise<string> {
  const all = (await loadWarehouse(companyId)).filter(i => !i.hidden)
  if (!all.length)
    return 'Magazyn tej firmy jest pusty (żadna faktura zakupowa nie została jeszcze wczytana do magazynu: Firma → Magazyn → „Wczytaj faktury”).'
  const price = (i: (typeof all)[number]) => i.avg_price ?? i.last_price ?? 0
  const list = all.filter(i => has(q, i.name, i.category, ...(i.aliases ?? [])))
  const inStock = list.filter(i => i.stock > 0.0001)
  const value = inStock.reduce((a, i) => a + i.stock * price(i), 0)
  const low = list.filter(i => i.min_qty != null && i.stock < i.min_qty)
  const byCat = new Map<string, { n: number; v: number }>()
  for (const i of inStock) {
    const c = i.category || 'bez kategorii'
    const x = byCat.get(c) ?? { n: 0, v: 0 }
    x.n++
    x.v += i.stock * price(i)
    byCat.set(c, x)
  }
  const top = [...inStock].sort((a, b) => b.stock * price(b) - a.stock * price(a)).slice(0, q ? 40 : 15)

  // Magazyn budowy: wydania na budowy (projekty) i remanenty
  const [issues, stocktakes] = await Promise.all([
    allRows(
      sb
        .from('warehouse_moves')
        .select('project_id, qty, unit_price, item_id')
        .eq('company_id', companyId)
        .eq('kind', 'out')
        .not('project_id', 'is', null),
    ),
    sb
      .from('warehouse_stocktakes')
      .select('stocktake_date, title, status, closed_at')
      .eq('company_id', companyId)
      .order('stocktake_date', { ascending: false })
      .limit(5),
  ])
  const ids = new Set(list.map(i => i.id))
  const perProject = new Map<string, number>()
  for (const m of (issues.error ? [] : (issues.data ?? [])) as Row[]) {
    if (q && !ids.has(String(m.item_id))) continue
    const k = String(m.project_id)
    perProject.set(k, (perProject.get(k) ?? 0) + n(m.qty) * n(m.unit_price))
  }
  let projectLines: string[] = []
  if (perProject.size) {
    const { data: projs } = await sb
      .from('projects')
      .select('id, name')
      .eq('company_id', companyId)
      .in('id', [...perProject.keys()].slice(0, 200))
    const names = new Map(((projs ?? []) as Row[]).map(p => [String(p.id), s(p.name)]))
    projectLines = [...perProject.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([id, v]) => `- ${names.get(id) ?? 'budowa'}: wydano za ${money(v)} netto`)
  }
  const st = (stocktakes.error ? [] : (stocktakes.data ?? [])) as Row[]

  return [
    `Magazyn${q ? ` (filtr „${s(q)}”)` : ''}: ${list.length} pozycji (kart towarów), w tym ${inStock.length} ze stanem większym od zera; wartość stanu ok. ${money(value)} netto (średnie ceny zakupu).`,
    `Poniżej stanu minimalnego: ${low.length}${
      low.length
        ? ` – ${low
            .slice(0, 10)
            .map(i => `${s(i.name)} (${qty(i.stock)} / min ${qty(i.min_qty ?? 0)} ${s(i.unit)})`)
            .join('; ')}`
        : ''
    }`,
    `Kategorie: ${
      [...byCat.entries()]
        .sort((a, b) => b[1].v - a[1].v)
        .map(([c, x]) => `${s(c)}: ${x.n} poz., ${money(x.v)}`)
        .join('; ') || '—'
    }`,
    `${q ? 'Pozycje' : 'Największe wartości na stanie'}:`,
    ...top.map(
      i =>
        `- ${s(i.name)}: stan ${qty(i.stock)} ${s(i.unit)} (przyjęto ${qty(i.received)}, wydano ${qty(i.issued)}), śr. cena ${money(price(i))}, ostatni zakup ${date(i.last_purchase_at)}`,
    ),
    ...(projectLines.length
      ? ['Magazyn budowy – wydania na budowy (wartość netto):', ...projectLines]
      : ['Wydań na budowy brak.']),
    st.length
      ? `Remanenty: ${st.map(r => `${date(r.stocktake_date)} ${s(r.title)} (${r.status === 'closed' ? 'zamknięty' : 'otwarty'})`).join('; ')}`
      : 'Remanentów jeszcze nie było.',
  ].join('\n')
}

export async function salesData(sb: SupabaseClient, companyId: string, q: string | null): Promise<string> {
  const [app, ksef, arch] = await Promise.all([
    allRows(
      sb
        .from('sales_invoices')
        .select(
          'number, issue_date, net_total, gross_total, net_pln, gross_pln, currency, exchange_rate, ksef_number, buyer_name, kind',
        )
        .eq('company_id', companyId)
        .not('status', 'in', '(draft,cancelled)'),
    ),
    allRows(
      sb
        .from('ksef_imported_invoices')
        .select(
          'issue_date, net_amount, gross_amount, net_pln, gross_pln, exchange_rate, currency, ksef_number, buyer_name, invoice_number',
        )
        .eq('company_id', companyId)
        .eq('subject_type', 'Subject1')
        .neq('review_status', 'hidden'),
    ),
    // faktury sprzed KSeF wczytane do archiwum (Import → Archiwum)
    allRows(
      sb
        .from('archived_invoices')
        .select('issue_date, net_amount, gross_amount, currency, number, counterparty_name')
        .eq('company_id', companyId)
        .eq('kind', 'sale'),
    ),
  ])
  if (app.error && ksef.error) throw new Error(app.error.message)
  // Faktury walutowe z kursem liczymy w PLN (kurs NBP z dnia roboczego przed wystawieniem)
  type Inv = { d: string; net: number; gross: number; party: string; cur: string; fx?: boolean }
  const conv = (cur: unknown, rate: unknown) => String(cur || 'UAH') !== 'UAH' && n(rate) > 0
  const own = ((app.data ?? []) as Row[]).filter(r => !/proforma/i.test(String(r.kind ?? '')))
  const ownKsef = new Set(own.map(r => r.ksef_number).filter(Boolean))
  const rows: Inv[] = [
    ...own.map(r => ({
      d: String(r.issue_date ?? ''),
      net: n(r.net_pln ?? r.net_total),
      gross: n(r.gross_pln ?? r.gross_total),
      party: s(r.buyer_name),
      cur: conv(r.currency, r.exchange_rate) ? 'UAH' : String(r.currency || 'UAH'),
      fx: conv(r.currency, r.exchange_rate),
    })),
    ...((ksef.data ?? []) as Row[])
      .filter(r => !r.ksef_number || !ownKsef.has(r.ksef_number))
      .map(r => ({
        d: String(r.issue_date ?? ''),
        net: n(r.net_pln ?? r.net_amount),
        gross: n(r.gross_pln ?? r.gross_amount),
        party: s(r.buyer_name),
        cur: conv(r.currency, r.exchange_rate) ? 'UAH' : String(r.currency || 'UAH'),
        fx: conv(r.currency, r.exchange_rate),
      })),
  ]
  const known = new Set(
    [
      ...own.map(r => String(r.number ?? '')),
      ...((ksef.data ?? []) as Row[]).map(r => String(r.invoice_number ?? '')),
    ].filter(Boolean),
  )
  for (const r of (arch.error ? [] : (arch.data ?? [])) as Row[]) {
    if (known.has(String(r.number ?? ''))) continue
    rows.push({
      d: String(r.issue_date ?? ''),
      net: n(r.net_amount),
      gross: n(r.gross_amount),
      party: s(r.counterparty_name),
      cur: String(r.currency || 'UAH'),
    })
  }
  const found = rows.filter(r => r.d && has(q, r.party))
  if (!found.length) return q ? `Brak faktur sprzedaży dla „${s(q)}”.` : 'Brak faktur sprzedaży.'
  const pln = found.filter(r => r.cur === 'UAH')
  const other = found.length - pln.length
  const converted = pln.filter(r => r.fx).length
  const agg = (key: (r: Inv) => string) => {
    const m = new Map<string, { c: number; net: number; gross: number }>()
    for (const r of pln) {
      const k = key(r)
      const x = m.get(k) ?? { c: 0, net: 0, gross: 0 }
      x.c++
      x.net += r.net
      x.gross += r.gross
      m.set(k, x)
    }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  }
  const years = agg(r => r.d.slice(0, 4))
  const months = agg(r => r.d.slice(0, 7)).slice(-14)
  const buyers = q
    ? []
    : agg(r => r.party)
        .sort((a, b) => b[1].net - a[1].net)
        .slice(0, 10)
  const total = pln.reduce((a, r) => ({ net: a.net + r.net, gross: a.gross + r.gross }), { net: 0, gross: 0 })
  return [
    `Sprzedaż${q ? ` dla „${s(q)}”` : ''} (faktury z aplikacji, z KSeF i z archiwum sprzed KSeF, bez szkiców i anulowanych), dane od ${date(pln.map(r => r.d).sort()[0])}: ${found.length} faktur, razem netto ${money(total.net)}, brutto ${money(total.gross)} (PLN)${converted ? `; ${converted} faktur w walutach obcych przeliczonych na PLN po średnim kursie NBP z dnia roboczego przed wystawieniem` : ''}${other ? `; ${other} faktur w walutach obcych bez kursu pominiętych w sumach` : ''}.`,
    'Wg lat:',
    ...years.map(([y, x]) => `- ${y}: ${x.c} faktur, netto ${money(x.net)}, brutto ${money(x.gross)}`),
    'Ostatnie miesiące:',
    ...months.map(
      ([m, x]) => `- ${m.slice(5)}.${m.slice(0, 4)}: ${x.c} faktur, netto ${money(x.net)}, brutto ${money(x.gross)}`,
    ),
    ...(buyers.length
      ? [
          'Najwięksi nabywcy (netto, cały okres):',
          ...buyers.map(([b, x]) => `- ${b || '—'}: ${x.c} faktur, netto ${money(x.net)}`),
        ]
      : []),
    'Korekty są wliczone (zmniejszają sumy). Lata sprzed KSeF są tylko wtedy, gdy faktury wystawiano w aplikacji albo wczytano je do archiwum.',
  ].join('\n')
}

export async function offersData(sb: SupabaseClient, companyId: string, q: string | null): Promise<string> {
  const { data, error } = await sb
    .from('sales_offers')
    .select(
      'number, title, status, issue_date, valid_until, buyer_name, net_total, gross_total, currency, invoice_id, items, costing',
    )
    .eq('company_id', companyId)
    .order('issue_date', { ascending: false })
    .limit(300)
  if (error) throw new Error(error.message)
  const all = (data ?? []) as Row[]
  const t = (q ?? '').trim().toLowerCase()
  // Dokładny numer (OF/2/2026) wygrywa z fragmentem (OF/2 pasuje też do OF/20/…)
  const exact = t ? all.filter(o => String(o.number ?? '').toLowerCase() === t) : []
  const rows = exact.length ? exact : all.filter(o => has(q, o.buyer_name, o.title, o.number))
  if (!rows.length) return t ? `Brak ofert pasujących do „${s(q)}”.` : 'Brak ofert.'
  const label: Record<string, string> = {
    draft: 'szkic',
    sent: 'wysłana',
    accepted: 'zaakceptowana',
    rejected: 'odrzucona',
    expired: 'wygasła',
  }
  const count = new Map<string, number>()
  for (const o of rows) count.set(String(o.status), (count.get(String(o.status)) ?? 0) + 1)
  const list = [
    `Oferty: ${rows.length} (${[...count.entries()].map(([k, v]) => `${label[k] ?? k}: ${v}`).join(', ')})`,
    ...rows
      .slice(0, 40)
      .map(
        o =>
          `- ${s(o.number) || 'bez numeru'} ${s(o.title)} dla ${s(o.buyer_name) || '—'}, ${date(o.issue_date)}, ważna do ${date(o.valid_until)}, ${Array.isArray(o.items) ? o.items.length : 0} pozycji, netto ${money(n(o.net_total), String(o.currency || 'UAH'))}, ${label[String(o.status)] ?? s(o.status)}${o.invoice_id ? ', zafakturowana' : ''}`,
      ),
  ]
  if (rows.length > 2)
    return [
      ...list,
      'Pozycje (ceny, kalkulacja, zestawy materiałów) pokażę po podaniu numeru oferty w polu szukaj, np. „OF/2/2026”.',
    ].join('\n')
  const ctx = await offerDetailContext(sb, companyId, rows)
  return [...list, '', ...rows.map(o => formatOfferDetail(o, ctx))].join('\n')
}

async function offerDetailContext(sb: SupabaseClient, companyId: string, offers: Row[]): Promise<OfferDetailContext> {
  const ids = [
    ...new Set(
      offers
        .flatMap(o => (Array.isArray(o.items) ? (o.items as Row[]) : []).map(i => i.product_id))
        .filter((x): x is string => typeof x === 'string' && !!x),
    ),
  ]
  const [p, k] = await Promise.all([
    ids.length
      ? sb
          .from('invoice_products')
          .select('id, name, cost_base_material, cost_aux_material, cost_labor, kit_id')
          .eq('company_id', companyId)
          .in('id', ids.slice(0, 300))
      : Promise.resolve({ data: [], error: null }),
    allRows(sb.from('costing_kits').select('id, name').eq('company_id', companyId)),
  ])
  const nn = (v: unknown) => (v === null || v === undefined ? null : Number(v))
  return {
    // Starsze bazy bez kolumn kalkulacji / zestawów: pozycje i tak się pokażą, tylko bez porównania z cennikiem
    products: new Map(
      ((p.error ? [] : (p.data ?? [])) as Row[]).map(r => [
        String(r.id),
        {
          name: String(r.name ?? ''),
          cost_base_material: nn(r.cost_base_material),
          cost_aux_material: nn(r.cost_aux_material),
          cost_labor: nn(r.cost_labor),
          kit_id: (r.kit_id as string | null) ?? null,
        },
      ]),
    ),
    kits: new Map(((k.error ? [] : (k.data ?? [])) as Row[]).map(r => [String(r.id), String(r.name ?? '')])),
  }
}

export async function consumptionData(companyId: string, q: string | null): Promise<string> {
  if (!(await loadCostingSettings(companyId)))
    return 'W tej firmie nie jest włączona kalkulacja cen z kosztów, więc nie ma zakładki „Zużycie materiałów”.'
  try {
    return formatConsumption(await loadMaterialsData(companyId), q)
  } catch (e) {
    if (materialsMissing((e as Error).message))
      return 'Zakładka „Zużycie materiałów” nie jest jeszcze uruchomiona w bazie (administrator aplikacji musi uruchomić skrypt SQL).'
    throw e
  }
}

export async function retentionData(sb: SupabaseClient, companyId: string, q: string | null): Promise<string> {
  const today = todayInPoland()
  const cols = 'retention_amount, retention_due_date, retention_released_at, issue_date'
  const [app, ksef, arch] = await Promise.all([
    allRows(
      sb
        .from('sales_invoices')
        .select(`number, buyer_name, ${cols}`)
        .eq('company_id', companyId)
        .gt('retention_amount', 0),
    ),
    allRows(
      sb
        .from('ksef_imported_invoices')
        .select(`invoice_number, buyer_name, ${cols}`)
        .eq('company_id', companyId)
        .eq('subject_type', 'Subject1')
        .gt('retention_amount', 0),
    ),
    allRows(
      sb
        .from('archived_invoices')
        .select(`number, counterparty_name, ${cols}`)
        .eq('company_id', companyId)
        .gt('retention_amount', 0),
    ),
  ])
  if (app.error && ksef.error) throw new Error(app.error.message)
  const rows = [
    ...((app.data ?? []) as Row[]).map((r): Row => ({ ...r, nr: r.number, party: r.buyer_name })),
    ...((ksef.error ? [] : (ksef.data ?? [])) as Row[]).map((r): Row => ({
      ...r,
      nr: r.invoice_number,
      party: r.buyer_name,
    })),
    ...((arch.error ? [] : (arch.data ?? [])) as Row[]).map((r): Row => ({
      ...r,
      nr: r.number,
      party: r.counterparty_name,
    })),
  ].filter(r => has(q, r.party, r.nr))
  const open = rows
    .filter(r => !r.retention_released_at)
    .sort((a, b) => String(a.retention_due_date ?? '9999').localeCompare(String(b.retention_due_date ?? '9999')))
  if (!rows.length) return 'Brak kaucji gwarancyjnych na fakturach.'
  const sum = open.reduce((a, r) => a + n(r.retention_amount), 0)
  const due = open.filter(r => r.retention_due_date && String(r.retention_due_date) <= today)
  return [
    `Kaucje zatrzymane (niezwrócone): ${open.length} na ${money(sum)}; do odzyskania już teraz (termin minął): ${due.length} na ${money(due.reduce((a, r) => a + n(r.retention_amount), 0))}. Zwrócone: ${rows.length - open.length}.`,
    ...open
      .slice(0, 40)
      .map(
        r =>
          `- ${s(r.nr)}, ${s(r.party)}: ${money(n(r.retention_amount))}, zwrot ${date(r.retention_due_date)}${r.retention_due_date && String(r.retention_due_date) <= today ? ' [DO ODZYSKANIA]' : ''}`,
      ),
  ].join('\n')
}

export async function recurringData(sb: SupabaseClient, companyId: string, q: string | null): Promise<string> {
  const { data, error } = await sb
    .from('recurring_invoices')
    .select(
      'name, frequency, interval_count, next_run, end_date, generated_count, active, auto_issue, auto_ksef, last_run_at, last_error',
    )
    .eq('company_id', companyId)
    .order('next_run')
    .limit(200)
  if (error) throw new Error(error.message)
  const rows = ((data ?? []) as Row[]).filter(r => has(q, r.name))
  if (!rows.length) return 'Brak faktur cyklicznych.'
  const freq: Record<string, string> = {
    monthly: 'co miesiąc',
    weekly: 'co tydzień',
    quarterly: 'co kwartał',
    yearly: 'co rok',
  }
  return [
    `Faktury cykliczne: ${rows.length} (aktywne ${rows.filter(r => r.active).length})`,
    ...rows.map(
      r =>
        `- ${s(r.name)}: ${freq[String(r.frequency)] ?? s(r.frequency)}${n(r.interval_count) > 1 ? ` (co ${n(r.interval_count)})` : ''}, następna ${date(r.next_run)}, wystawiono ${n(r.generated_count)}${r.auto_issue ? ', wystawia automatycznie' : ', tworzy szkic'}${r.auto_ksef ? ' + KSeF' : ''}${r.active ? '' : ' [WSTRZYMANA]'}${r.last_error ? ` – ostatni błąd: ${s(String(r.last_error).slice(0, 80))}` : ''}`,
    ),
  ].join('\n')
}

export async function bankData(
  sb: SupabaseClient,
  companyId: string,
  q: string | null,
  role: string | null = null,
): Promise<string> {
  const today = todayInPoland()
  const from = new Date(Date.parse(today + 'T12:00:00Z') - 90 * 86_400_000).toISOString().slice(0, 10)
  const [acc, tx] = await Promise.all([
    sb
      .from('company_bank_accounts')
      .select('id, name, bank_name, account_number, currency, is_default, status')
      .eq('company_id', companyId)
      .limit(50),
    allRows(
      sb
        .from('bank_transactions')
        .select('bank_account_id, booking_date, amount, currency, counterparty_name, title, status, transfer_kind')
        .eq('company_id', companyId)
        .gte('booking_date', from)
        .order('booking_date', { ascending: false }),
    ),
  ])
  if (acc.error && tx.error) throw new Error(acc.error.message)
  // Księgowa: tylko rachunki, które właściciel jej udostępnił (u ФОП domyślnie żadne)
  const vis = await bankVisibility(companyId, { role })
  if (vis.restricted && !vis.visibleIds.length) {
    return 'Власник фірми не відкрив бухгалтеру банківські рахунки (залишки й виписки). Увімкнути можна біля рахунку: Рахунки компанії → рахунок → Налаштування рахунку → Показати рахунок бухгалтеру.'
  }
  const accRows = ((acc.data ?? []) as Row[]).filter(a => vis.sees(a.id as string))
  const txRows = ((tx.data ?? []) as Row[]).filter(t => vis.sees(t.bank_account_id as string | null))
  const accounts = accRows.map(
    a =>
      `- ${s(a.name) || s(a.bank_name) || 'rachunek'} (${s(a.bank_name)}, …${String(a.account_number ?? '')
        .replace(/\s/g, '')
        .slice(-4)}, ${s(a.currency) || 'UAH'})${a.is_default ? ' – domyślny' : ''}`,
  )
  const rows = txRows.filter(t => has(q, t.counterparty_name, t.title))
  const pln = rows.filter(
    t => (t.currency ?? 'UAH') === 'UAH' && t.transfer_kind !== 'own' && t.transfer_kind !== 'vat',
  )
  const inflow = pln.filter(t => n(t.amount) > 0)
  const outflow = pln.filter(t => n(t.amount) < 0)
  const unmatched = rows.filter(t => t.status === 'new')
  const perMonth = new Map<string, { in: number; out: number }>()
  for (const t of pln) {
    const k = String(t.booking_date).slice(0, 7)
    const x = perMonth.get(k) ?? { in: 0, out: 0 }
    if (n(t.amount) > 0) x.in += n(t.amount)
    else x.out += -n(t.amount)
    perMonth.set(k, x)
  }
  return [
    `Rachunki firmy: ${accounts.length}`,
    ...accounts,
    `Operacje z wyciągów za ostatnie 90 dni${q ? ` (filtr „${s(q)}”)` : ''}: ${rows.length}; wpływy ${money(inflow.reduce((a, t) => a + n(t.amount), 0))}, wydatki ${money(-outflow.reduce((a, t) => a + n(t.amount), 0))} (PLN, bez przelewów własnych i na rachunek VAT).`,
    ...[...perMonth.entries()]
      .sort()
      .map(([m, x]) => `- ${m.slice(5)}.${m.slice(0, 4)}: wpływy ${money(x.in)}, wydatki ${money(x.out)}`),
    `Nierozliczone operacje (bez dopasowanej faktury): ${unmatched.length}`,
    'Salda rachunku w aplikacji nie ma – są tylko operacje z zaimportowanych wyciągów.',
    ...(q
      ? rows
          .slice(0, 30)
          .map(
            t =>
              `- ${date(t.booking_date)} ${money(n(t.amount), String(t.currency || 'UAH'))} ${s(t.counterparty_name)}: ${s(String(t.title ?? '').slice(0, 60))}`,
          )
      : []),
  ].join('\n')
}
