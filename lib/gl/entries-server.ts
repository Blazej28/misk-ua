import { createServiceRoleClient } from '@/lib/supabase/server'
import { isMissingTable } from '@/lib/db-missing'
import { fetchAll } from '@/lib/supabase/fetch-all'
import type { JpkKrEntry } from '@/lib/gl/jpk-kr-pd'

/** Zaksięgowane dowody roku z dekretami, numerem KSeF i osobą księgującą (JPK_KR_PD, eksport do innych programów). */
export async function loadEntries(companyId: string, year: number): Promise<JpkKrEntry[]> {
  const supabase = createServiceRoleClient()
  // Wszystkie dowody roku stronami (PostgREST oddaje najwyżej 1000 wierszy – A2-01, przegląd architektury)
  const page = (from: number, to: number) =>
    supabase
      .from('gl_entries')
      .select(
        'id, entry_no, journal, doc_number, doc_date, operation_date, booking_date, description, counterparty_nip, counterparty_name, source_key, posted_by, gl_lines(account_number, side, amount, description, counterparty_nip, counterparty_name)',
      )
      .eq('company_id', companyId)
      .eq('year', year)
      .eq('status', 'posted')
      .order('entry_no')
      .order('id')
      .range(from, to)
  type Row = NonNullable<Awaited<ReturnType<typeof page>>['data']>[number]
  let rows: Row[]
  try {
    rows = await fetchAll<Row>(page)
  } catch (e) {
    if (isMissingTable(e as { code?: string; message?: string })) return []
    throw e
  }

  // numery KSeF faktur sprzedaży (D_12)
  const ksef = new Map<string, string>()
  const ids = (prefix: string) =>
    rows
      .map(r => String(r.source_key ?? ''))
      .filter(k => k.startsWith(prefix))
      .map(k => k.slice(prefix.length))
  for (const [prefix, table] of [
    ['sale:', 'sales_invoices'],
    ['ksefs:', 'ksef_imported_invoices'],
  ] as const) {
    const list = ids(prefix)
    for (let i = 0; i < list.length; i += 300) {
      const { data: inv } = await supabase
        .from(table)
        .select('id, ksef_number')
        .in('id', list.slice(i, i + 300))
      for (const x of inv ?? []) if (x.ksef_number) ksef.set(prefix + x.id, x.ksef_number)
    }
  }
  // kto zaksięgował (D_9)
  const userIds = [...new Set(rows.map(r => r.posted_by).filter(Boolean))] as string[]
  const names = new Map<string, string>()
  if (userIds.length) {
    const { data: users } = await supabase.from('users').select('id, name').in('id', userIds)
    for (const u of users ?? []) if (u.name) names.set(u.id, u.name)
  }

  return rows.map(r => ({
    entry_no: r.entry_no,
    journal: r.journal,
    doc_number: r.doc_number,
    doc_date: r.doc_date,
    operation_date: r.operation_date,
    booking_date: r.booking_date,
    description: r.description,
    counterparty_nip: r.counterparty_nip,
    counterparty_name: r.counterparty_name,
    posted_by_name: (r.posted_by && names.get(r.posted_by)) || null,
    ksef_number: (r.source_key && ksef.get(r.source_key)) || null,
    lines: ((r.gl_lines ?? []) as Record<string, unknown>[]).map(l => ({
      account_number: String(l.account_number),
      side: l.side as 'Wn' | 'Ma',
      amount: Number(l.amount) || 0,
      description: (l.description as string) || null,
      counterparty_nip: (l.counterparty_nip as string) || null,
      counterparty_name: (l.counterparty_name as string) || null,
    })),
  }))
}
