import { createServiceRoleClient } from '@/lib/supabase/server'
import { officeCompanies } from '@/lib/office/server'
import { isMissingTable } from '@/lib/db-missing'
import { chunks, fetchAll } from '@/lib/supabase/fetch-all'
import { clientState, type JpkClientRow, type JpkFileRow, type JpkSubmissionRow } from './core'

/** Stan JPK_V7 za miesiąc (RRRR-MM) u wszystkich klientów biura. */
export async function jpkClients(scope: string[] | null, month: string) {
  const db = createServiceRoleClient()
  const year = Number(month.slice(0, 4))
  const mon = Number(month.slice(5, 7))
  const companies = await officeCompanies(scope)
  const ids = companies.map(c => c.id)
  const inIds = ids.length ? ids : ['__none__']
  // Wszystkie pliki miesiąca stronami (max-rows 1000: kolejne „Generuj” u 200 klientów to szybko ponad 1000
  // plików, a ucięte były właśnie najnowsze – klient z UPO wyglądał na niewysłanego)
  const [fileLists, { data: settings }] = await Promise.all([
    Promise.all(
      chunks(inIds, 100).map(part =>
        fetchAll<JpkFileRow>((from, to) =>
          db
            .from('jpk_files')
            .select(
              'id, company_id, variant, purpose, has_declaration, to_pay, excess, sales_count, purchase_count, created_at',
            )
            .in('company_id', part)
            .eq('year', year)
            .eq('month', mon)
            .order('id')
            .range(from, to),
        ),
      ),
    ),
    db.from('invoice_settings').select('company_id, jpk_period').in('company_id', inIds),
  ])
  const files = fileLists.flat()
  const fileRows = files.map(f => ({
    ...f,
    to_pay: Number(f.to_pay) || 0,
    excess: Number(f.excess) || 0,
  }))
  const fileIds = fileRows.map(f => f.id)
  const subs: JpkSubmissionRow[] = []
  // Porcjami: 1000 id w `.in()` to zbyt długi adres GET
  for (const part of chunks(fileIds, 150)) {
    const { data, error: e2 } = await db
      .from('mf_submissions')
      .select('id, source_id, env, status, created_at')
      .eq('source', 'jpk_v7')
      .in('source_id', part)
      .limit(1000)
    if (e2) {
      if (isMissingTable(e2)) break
      throw new Error(e2.message)
    }
    subs.push(...((data ?? []) as JpkSubmissionRow[]))
  }
  const period = new Map(
    ((settings ?? []) as { company_id: string; jpk_period: string | null }[]).map(s => [
      s.company_id,
      s.jpk_period === 'K' ? 'K' : 'M',
    ]),
  )
  const rows: (JpkClientRow & { period: string })[] = companies.map(c => ({
    company_id: c.id,
    name: c.name,
    nip: c.nip,
    period: period.get(c.id) ?? 'M',
    ...clientState(
      c.vat_payer !== false,
      fileRows.filter(f => f.company_id === c.id),
      subs,
    ),
  }))
  return rows
}
