import { createServiceRoleClient } from '@/lib/supabase/server'
import { isMissingTable } from '@/lib/db-missing'
import { proposeEntries, type GlLineInput } from './auto'
import type { BookedEntry, KsefDocInfo } from './ksef-diff'
import { allRows, rowsIn } from '@/lib/supabase/fetch-all'

/** Dane do porównania faktur (KSeF i wystawionych w aplikacji) z dowodami w dzienniku za miesiąc. */
const num = (v: unknown) => (v == null ? null : Number(v))

export async function loadKsefDiffInput(companyId: string, month: string) {
  const supabase = createServiceRoleClient()
  const proposals = await proposeEntries(companyId, month)
  const keys = proposals.map(p => p.source_key).filter((k): k is string => !!k && /^(sale|ksefs|ksefz):/.test(k))
  const booked = new Map<string, BookedEntry>()
  const docs: KsefDocInfo[] = []
  if (keys.length) {
    const sel = 'id, status, source_key, doc_number, gl_lines(account_number, side, amount)'
    const data: unknown[] = []
    const queries = []
    for (let i = 0; i < keys.length; i += 150)
      queries.push(
        allRows(
          supabase
            .from('gl_entries')
            .select(sel)
            .eq('company_id', companyId)
            .in('source_key', keys.slice(i, i + 150)),
        ),
      )
    queries.push(
      allRows(supabase.from('gl_entries').select(sel).eq('company_id', companyId).like('source_key', 'kor:%')),
    )
    for (const q of await Promise.all(queries)) {
      if (q.error && !isMissingTable(q.error)) throw new Error(q.error.message)
      data.push(...(q.data ?? []))
    }
    const rows = data as {
      id: string
      status: 'buffer' | 'posted'
      source_key: string
      doc_number: string
      gl_lines: GlLineInput[]
    }[]
    for (const r of rows)
      if (!r.source_key.startsWith('kor:'))
        booked.set(r.source_key, {
          id: r.id,
          status: r.status,
          source_key: r.source_key,
          doc_number: r.doc_number,
          lines: (r.gl_lines ?? []).map(l => ({ ...l, amount: Number(l.amount) })),
        })
    // korekty PK zrobione wcześniej przyciskiem „Popraw” liczą się razem z dowodem
    for (const r of rows) {
      const m = /^kor:(.+):\d+$/.exec(r.source_key)
      const b = m && booked.get(m[1])
      if (b) b.lines.push(...(r.gl_lines ?? []).map(l => ({ ...l, amount: Number(l.amount) })))
    }
    const ksefIds = keys.filter(k => k.startsWith('ksef')).map(k => k.split(':')[1])
    {
      const { data: k, error } = await rowsIn(ksefIds, part =>
        supabase
          .from('ksef_imported_invoices')
          .select('id, subject_type, currency, exchange_rate, net_amount, vat_amount, gross_amount')
          .in('id', part),
      )
      if (error) throw new Error(error.message)
      for (const d of k)
        docs.push({
          source_key: `${d.subject_type === 'Subject1' ? 'ksefs' : 'ksefz'}:${d.id}`,
          currency: d.currency,
          exchange_rate: num(d.exchange_rate),
          net: num(d.net_amount),
          vat: num(d.vat_amount),
          gross: num(d.gross_amount),
        })
    }
  }
  return { proposals, booked, docs }
}
