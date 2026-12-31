import { createServiceRoleClient } from '@/lib/supabase/server'
import { czuwanieAlerts, defaultCzuwanieMonth, todayPl } from '@/lib/czuwanie/server'
import { proposalsOffFor } from '@/lib/modules/server'
import { officeCompanies, officeStaff } from '@/lib/office/server'
import { foreignPeople, officeRows, officeView } from '@/lib/office/office-rows'
import {
  addDays,
  coveringFor,
  dayPlural,
  obligationTasks,
  reviewTasks,
  sortTasks,
  type DayTask,
  type ObligationRow,
  type Substitution,
} from './core'
import type { DocReview } from '@/lib/reviews/core'
import { dueWindowEnd } from '@/lib/tax/deadlines'
import { withEffectiveDue } from '@/lib/tax/due-dates'
import { allRows } from '@/lib/supabase/fetch-all'

const monthLabel = (m: string) => `${m.slice(5, 7)}.${m.slice(0, 4)}`

/** Zadania „Mojego dnia” dla firm w zakresie księgowej (scope) i osoby userId; podatki i ZUS: po terminie i 5 dni roboczych naprzód. */
export async function myDay(userId: string, scope: string[]) {
  const db = createServiceRoleClient()
  const today = todayPl()
  const companies = await officeCompanies(scope)
  const ids = companies.map(c => c.id)
  const inIds = ids.length ? ids : ['__none__']
  const names = new Map(companies.map(c => [c.id, c.name]))
  const czMonth = defaultCzuwanieMonth(today)
  const sentBefore = new Date(Date.now() - 3 * 86400_000).toISOString()

  // Zastępstwa na urlop: kogo dziś zastępuję (jego klienci i zadania są też „moje”)
  const { data: subsData, error: subsErr } = await db
    .from('office_substitutions')
    .select('id, from_user_id, to_user_id, date_from, date_to, cancelled_at')
    .or(`to_user_id.eq.${userId},from_user_id.eq.${userId}`)
    .is('cancelled_at', null)
    .gte('date_to', today)
    .order('date_from')
  const subs = (subsData ?? []) as Substitution[]
  const covering = coveringFor(subs, userId, today)
  const people = [userId, ...covering]

  const [obl, ksef, missing, changes, settings, tasks, alerts, staff, reviews, notMine] = await Promise.all([
    allRows(
      db
        .from('tax_obligations')
        .select('company_id, tax_type, amount, paid_amount, due_date, status, sent_at, client_paid_at, month')
        .in('company_id', inIds)
        .neq('status', 'paid')
        .lte('due_date', dueWindowEnd(today)),
    ),
    allRows(db.from('ksef_imported_invoices').select('company_id').in('company_id', inIds).eq('review_status', 'new')),
    allRows(
      db
        .from('missing_requests')
        .select('company_id, month, sent_at')
        .in('company_id', inIds)
        .eq('status', 'open')
        .not('sent_at', 'is', null)
        .lt('sent_at', sentBefore),
    ),
    allRows(
      db.from('month_closing_changes').select('company_id, month').in('company_id', inIds).is('acknowledged_at', null),
    ),
    db
      .from('office_client_settings')
      .select('company_id, accountant_user_id, office_key, updated_by, updated_at')
      .in('company_id', inIds),
    db
      .from('office_tasks')
      .select('id, company_id, title, due_date, assignee_id, created_by, done_at')
      .is('done_at', null)
      .or(`assignee_id.in.(${people.join(',')}),created_by.eq.${userId},company_id.in.(${inIds.join(',')})`)
      .order('due_date', { ascending: true, nullsFirst: false })
      .limit(500),
    // Bez klientów, przy których ta osoba schowała u siebie „MiSKa proponuje”
    proposalsOffFor(userId)
      .then(off =>
        czuwanieAlerts(
          db,
          ids.filter(id => !off.has(id)),
          czMonth,
          today,
        ),
      )
      .catch(() => null),
    officeStaff(ids),
    db
      .from('doc_reviews')
      .select(
        'id, company_id, source, source_id, label, requested_by, reviewer_id, status, request_note, note, created_at, decided_at',
      )
      .in('company_id', inIds)
      .or(`reviewer_id.in.(${people.join(',')}),requested_by.in.(${people.join(',')})`)
      .gte('created_at', `${addDays(today, -90)}T00:00:00Z`)
      .limit(500),
    // „To nie moja faktura”: zgłoszenia klientów do potwierdzenia
    allRows(
      db
        .from('ksef_imported_invoices')
        .select('company_id')
        .in('company_id', inIds)
        .not('not_mine_at', 'is', null)
        .is('not_mine_confirmed_at', null),
    ),
  ])

  // Klient dwóch biur: opiekunowie i zadania tylko tego biura (zadania przydzielone mnie albo zastępowanym – zawsze)
  const view = await officeView(userId, ids)
  const [mySettings, foreign] = await Promise.all([
    officeRows(view, settings.data, s => String(s.company_id)),
    foreignPeople(
      view,
      (tasks.data ?? []).map(t => t.created_by as string),
    ),
  ])
  const myTasks = (tasks.data ?? []).filter(
    t => people.includes(t.assignee_id as string) || !foreign.has(t.created_by as string),
  )

  // Czego nie udało się wczytać: lista jest wtedy krótsza, więc ekran musi to powiedzieć
  const failed = (
    [
      [obl.error, 'podatki i ZUS'],
      [ksef.error, 'nowe faktury z KSeF'],
      [notMine.error, 'zgłoszenia „To nie moja faktura”'],
      [missing.error, 'listy braków'],
      [changes.error, 'zmiany w zamkniętych miesiącach'],
      [settings.error, 'opiekunowie klientów'],
      [tasks.error, 'zadania biura'],
      [!alerts, 'MiSKa proponuje'],
      [reviews.error, 'dokumenty do sprawdzenia'],
      [subsErr, 'zastępstwa'],
    ] as const
  )
    .filter(([error]) => !!error)
    .map(([, label]) => label)

  const out: DayTask[] = obligationTasks(
    withEffectiveDue(obl.data as ObligationRow[] | null).map(o => ({
      ...o,
      amount: Number(o.amount),
      paid_amount: Number(o.paid_amount || 0),
    })),
    names,
    today,
  )

  const count = (rows: { company_id: string }[] | null) => {
    const m = new Map<string, number>()
    for (const r of rows ?? []) m.set(r.company_id, (m.get(r.company_id) ?? 0) + 1)
    return m
  }
  for (const [cid, n] of count(ksef.data as { company_id: string }[] | null))
    out.push({
      key: `ksef|${cid}`,
      kind: 'ksef',
      company_id: cid,
      company_name: names.get(cid) ?? null,
      title: `Nowe faktury z KSeF do przejrzenia: ${dayPlural(n, 'faktura', 'faktury', 'faktur')}`,
      href: '/ksef',
    })

  for (const [cid, n] of count(notMine.data as { company_id: string }[] | null))
    out.push({
      key: `notmine|${cid}`,
      kind: 'ksef',
      company_id: cid,
      company_name: names.get(cid) ?? null,
      title: `Klient zgłosił „To nie moja faktura”: ${dayPlural(n, 'faktura', 'faktury', 'faktur')} do potwierdzenia`,
      href: '/ksef?status=not_mine',
    })

  const miss = new Map<string, { n: number; month: string; sent: string }>()
  for (const r of (missing.data ?? []) as { company_id: string; month: string; sent_at: string }[]) {
    const k = `${r.company_id}|${r.month}`
    const g = miss.get(k) ?? { n: 0, month: r.month, sent: r.sent_at }
    g.n++
    if (r.sent_at < g.sent) g.sent = r.sent_at
    miss.set(k, g)
  }
  for (const [k, g] of miss) {
    const cid = k.split('|')[0]
    out.push({
      key: `missing|${k}`,
      kind: 'missing',
      company_id: cid,
      company_name: names.get(cid) ?? null,
      title: `Klient nie odpowiedział na listę braków za ${monthLabel(g.month)} (${dayPlural(g.n, 'pozycja', 'pozycje', 'pozycji')})`,
      detail: `Lista wysłana ${g.sent.slice(8, 10)}.${g.sent.slice(5, 7)} – warto przypomnieć`,
      href: `/braki?month=${g.month}`,
    })
  }

  const ch = new Map<string, number>()
  for (const r of (changes.data ?? []) as { company_id: string; month: string }[])
    ch.set(`${r.company_id}|${r.month}`, (ch.get(`${r.company_id}|${r.month}`) ?? 0) + 1)
  for (const [k, n] of ch) {
    const [cid, month] = k.split('|')
    out.push({
      key: `changes|${k}`,
      kind: 'changes',
      company_id: cid,
      company_name: names.get(cid) ?? null,
      title: `Zmiany w zamkniętym miesiącu ${monthLabel(month)}: ${dayPlural(n, 'dokument', 'dokumenty', 'dokumentów')}`,
      href: `/rozliczenie?month=${month}`,
    })
  }

  for (const [cid, list] of (alerts ?? new Map()) as Map<string, { name: string }[]>)
    out.push({
      key: `czuwanie|${cid}`,
      kind: 'czuwanie',
      company_id: cid,
      company_name: names.get(cid) ?? null,
      title: `Zapytaj o faktury za ${monthLabel(czMonth)}: ${list
        .slice(0, 2)
        .map(a => a.name)
        .join(', ')}${list.length > 2 ? ` i ${list.length - 2} inne` : ''}`,
      href: `/rozliczenie?month=${czMonth}`,
    })

  const staffName = new Map(staff.map(s => [s.id, s.name]))
  const allowed = new Set(ids)
  for (const t of myTasks as {
    id: string
    company_id: string | null
    title: string
    due_date: string | null
    assignee_id: string | null
    created_by: string
  }[]) {
    // Zadanie innej osoby przy firmie spoza zakresu – nie pokazujemy
    if (
      !(t.assignee_id && people.includes(t.assignee_id)) &&
      t.created_by !== userId &&
      !(t.company_id && allowed.has(t.company_id))
    )
      continue
    out.push({
      key: `manual|${t.id}`,
      kind: 'manual',
      task_id: t.id,
      company_id: t.company_id,
      company_name: t.company_id ? (names.get(t.company_id) ?? null) : null,
      title: t.title,
      href: null,
      due: t.due_date,
      assignee_id: t.assignee_id,
      assignee_name: t.assignee_id ? (staffName.get(t.assignee_id) ?? null) : null,
    })
  }

  out.push(...reviewTasks((reviews.data ?? []) as DocReview[], people, names, id => staffName.get(id) ?? null))

  const mine = mySettings
    .filter(
      (s: { accountant_user_id: string | null }) => !!s.accountant_user_id && people.includes(s.accountant_user_id),
    )
    .map((s: { company_id: string }) => s.company_id)

  const nameOf = (id: string) => staffName.get(id) ?? 'osoba spoza biura'
  // Opiekun klienta (Tablica statusów): kto odpowiada za sprawę w kolejce „Dziś”
  const owners: Record<string, { id: string; name: string }> = {}
  for (const x of mySettings as { company_id: string; accountant_user_id: string | null }[])
    if (x.accountant_user_id) owners[x.company_id] = { id: x.accountant_user_id, name: nameOf(x.accountant_user_id) }
  return {
    today,
    covering: covering.map(id => ({ id, name: nameOf(id) })),
    substitutions: subs.map(x => ({
      ...x,
      from_name: nameOf(x.from_user_id),
      to_name: nameOf(x.to_user_id),
      active: x.date_from <= today,
    })),
    tasks: sortTasks(out, today),
    failed,
    mine,
    owners,
    staff,
    companies: companies.map(c => ({ id: c.id, name: c.name })),
  }
}
