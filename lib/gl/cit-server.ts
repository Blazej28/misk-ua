import { createServiceRoleClient } from '@/lib/supabase/server'
import { loadAccounts, loadLines } from '@/lib/gl/ledger'
import { computeCit, DEFAULT_CIT, monthlyPl, type CitAdjustment, type CitSettings } from '@/lib/gl/cit'
import { depreciationCitAdjustments } from '@/lib/gl/depreciation-cit'
import { allRows } from '@/lib/supabase/fetch-all'

/** Stawka z karty firmy, dopóki nikt nie zapisał ustawień CIT na ten rok. */
async function defaultRate(companyId: string): Promise<CitSettings['rate']> {
  const { data } = await createServiceRoleClient()
    .from('companies')
    .select('tax_form')
    .eq('id', companyId)
    .maybeSingle()
  return data?.tax_form === 'cit_9' ? 9 : DEFAULT_CIT.rate
}

/**
 * Zaliczka CIT za miesiąc z zaksięgowanych dowodów (Sprawozdania → CIT). null, gdy miesiąc nie ma jeszcze
 * zaksięgowanych przychodów ani kosztów – wtedy kwoty nie podpowiadamy.
 */
export async function citAdvanceFromBooks(companyId: string, month: string) {
  const [year, m] = month.split('-').map(Number)
  const { accounts, ready } = await loadAccounts(companyId)
  if (!ready || !accounts.length) return null
  const last = new Date(Date.UTC(year, m, 0)).getUTCDate()
  const [lines, cit] = await Promise.all([
    loadLines(companyId, year, { to: `${month}-${String(last).padStart(2, '0')}` }),
    loadCit(companyId, year),
  ])
  if (!cit.ready || cit.settings.estonian) return null
  const pl = monthlyPl(lines, accounts, cit.taxFlags)
  if (!pl[m - 1].revenue && !pl[m - 1].costs) return null
  const row = computeCit(pl, cit.adjustments, cit.settings, cit.settings.loss_deduction).months[m - 1]
  return { advance: row.advance, income: row.income, method: cit.settings.method }
}

/** Ustawienia CIT, korekty i oznaczenia kont NKUP/NPNP za rok (Sprawozdania → CIT, CIT-8). */
export async function loadCit(companyId: string, year: number) {
  const supabase = createServiceRoleClient()
  const [{ data: s, error: se }, { data: adj }, { data: flags, error: fe }] = await Promise.all([
    supabase.from('cit_settings').select('*').eq('company_id', companyId).eq('year', year).maybeSingle(),
    supabase.from('cit_adjustments').select('*').eq('company_id', companyId).eq('year', year).order('month'),
    allRows(supabase.from('gl_accounts').select('number, tax_flag').eq('company_id', companyId)),
  ])
  const ready = !se && !fe
  const settings: CitSettings = s
    ? {
        rate: Number(s.rate) === 9 ? 9 : 19,
        method: s.method,
        simplified_tax: s.simplified_tax == null ? null : Number(s.simplified_tax),
        loss_deduction: Number(s.loss_deduction) || 0,
        estonian: !!s.estonian,
      }
    : { ...DEFAULT_CIT, rate: await defaultRate(companyId) }
  const adjustments = ((ready ? adj : []) ?? []).map(a => ({ ...a, amount: Number(a.amount) })) as (CitAdjustment & {
    id: string
  })[]
  const taxFlags: Record<string, 'nkup' | 'npnp' | null> = {}
  for (const f of (ready ? flags : []) ?? []) if (f.tax_flag) taxFlags[f.number] = f.tax_flag
  // Nadwyżka amortyzacji podatkowej nad bilansową (z ewidencji) jako koszt podatkowy spoza ksiąg
  const auto = await depreciationCitAdjustments(companyId, year)
  return { ready, settings, adjustments: [...adjustments, ...auto], taxFlags }
}
