import { redirect } from 'next/navigation'

// Dawny ekran z danymi przykładowymi. Rozliczenie miesiąca działa w /rozliczenie (te same parametry company i month).
export default async function MonthlySettlementPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const sp = await searchParams
  const q = new URLSearchParams()
  for (const k of ['company', 'month']) {
    const v = sp[k]
    if (typeof v === 'string' && v) q.set(k, v)
  }
  redirect(`/rozliczenie${q.size ? `?${q}` : ''}`)
}
