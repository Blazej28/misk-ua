import type { SupabaseClient } from '@supabase/supabase-js'
import { countUnread } from '@/lib/messages/counts'
import { escapeData, type SiSection } from '@/lib/si-msk/scope'

/**
 * Buduje blok danych firmy dla SI MSK – po stronie serwera, tylko z sekcji dozwolonych dla roli.
 * Same podsumowania (liczby, sumy, terminy): bez list kontrahentów, bez danych osobowych, bez wynagrodzeń.
 * Każda sekcja jest odporna na brak tabeli (wtedy „brak danych”).
 */
export async function buildCompanyData(
  supabase: SupabaseClient,
  companyId: string,
  userId: string,
  sections: SiSection[],
  now = new Date(),
): Promise<{ companyName: string; block: string }> {
  const { data: company } = await supabase.from('companies').select('name, nip').eq('id', companyId).maybeSingle()
  const companyName = (company?.name as string) || 'Firma'
  const today = now.toISOString().slice(0, 10)
  const monthStart = today.slice(0, 8) + '01'
  const lines: string[] = [`Firma: ${escapeData(companyName)}${company?.nip ? `, NIP ${escapeData(company.nip)}` : ''}`]

  const pln = (n: number) => `${n.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} zł`
  const safe = async (title: string, fn: () => Promise<string[]>) => {
    try {
      lines.push('', `## ${title}`, ...(await fn()))
    } catch {
      lines.push('', `## ${title}`, 'brak danych')
    }
  }

  if (sections.includes('sales')) {
    await safe('Faktury sprzedaży', async () => {
      const { data, error } = await supabase
        .from('sales_invoices')
        .select('issue_date, due_date, gross_total, payment_status, status')
        .eq('company_id', companyId)
        .neq('status', 'draft')
        .neq('status', 'cancelled')
        .gte('issue_date', `${now.getFullYear() - 1}-01-01`)
        .limit(5000)
      if (error) throw error
      const rows = (data ?? []) as { issue_date: string; due_date: string | null; gross_total: number | null; payment_status: string | null }[]
      const month = rows.filter(r => r.issue_date >= monthStart)
      const unpaid = rows.filter(r => r.payment_status !== 'paid')
      const overdue = unpaid.filter(r => r.due_date && r.due_date < today)
      const sum = (xs: typeof rows) => xs.reduce((n, r) => n + Number(r.gross_total || 0), 0)
      return [
        `Wystawione w tym miesiącu: ${month.length} szt., brutto ${pln(sum(month))}`,
        `Nieopłacone: ${unpaid.length} szt., brutto ${pln(sum(unpaid))}`,
        `Po terminie płatności: ${overdue.length} szt., brutto ${pln(sum(overdue))}`,
      ]
    })
  }

  if (sections.includes('costs')) {
    await safe('Dokumenty i koszty', async () => {
      const { data, error } = await supabase
        .from('documents')
        .select('status, created_at')
        .eq('company_id', companyId)
        .gte('created_at', monthStart)
        .limit(5000)
      if (error) throw error
      const byStatus = new Map<string, number>()
      for (const d of data ?? []) byStatus.set(String(d.status), (byStatus.get(String(d.status)) ?? 0) + 1)
      const parts = [...byStatus.entries()].map(([s, n]) => `${escapeData(s)}: ${n}`).join(', ')
      return [`Dokumenty dodane w tym miesiącu: ${(data ?? []).length}${parts ? ` (${parts})` : ''}`]
    })
  }

  if (sections.includes('taxes')) {
    await safe('Podatki i zobowiązania', async () => {
      const { data, error } = await supabase
        .from('tax_obligations')
        .select('tax_type, month, amount, due_date, status')
        .eq('company_id', companyId)
        .not('sent_at', 'is', null)
        .in('status', ['pending', 'overdue', 'partially_paid'])
        .order('due_date')
        .limit(8)
      if (error) throw error
      if (!data?.length) return ['Brak nieopłaconych zobowiązań w aplikacji']
      return data.map(
        t => `- ${escapeData(t.tax_type)} za ${escapeData(t.month)}: ${pln(Number(t.amount || 0))}, termin ${escapeData(t.due_date)}${t.status === 'overdue' ? ' (PO TERMINIE)' : ''}`,
      )
    })
  }

  if (sections.includes('hr')) {
    await safe('Kadry', async () => {
      const in30 = new Date(now.getTime() + 30 * 86400000).toISOString().slice(0, 10)
      const [emp, contracts, absences] = await Promise.all([
        supabase.from('employees').select('status').eq('company_id', companyId).limit(5000),
        supabase.from('employment_contracts').select('end_date').eq('company_id', companyId).gte('end_date', today).lte('end_date', in30).limit(1000),
        supabase.from('absences').select('status').eq('company_id', companyId).lte('start_date', today).gte('end_date', today).limit(1000),
      ])
      if (emp.error) throw emp.error
      const active = (emp.data ?? []).filter(e => !e.status || e.status === 'active').length
      return [
        `Pracownicy (aktywni): ${active} z ${(emp.data ?? []).length}`,
        `Umowy kończące się w ciągu 30 dni: ${contracts.error ? 'brak danych' : (contracts.data ?? []).length}`,
        `Osoby nieobecne dzisiaj: ${absences.error ? 'brak danych' : (absences.data ?? []).length}`,
      ]
    })
  }

  if (sections.includes('messages')) {
    await safe('Twoje wiadomości', async () => {
      const c = await countUnread(supabase, companyId, userId)
      return [`Nieprzeczytane wiadomości: ${c.unread}`, `Dokumenty czekające na Twój podpis: ${c.to_sign}`]
    })
  }

  return { companyName, block: lines.join('\n') }
}
