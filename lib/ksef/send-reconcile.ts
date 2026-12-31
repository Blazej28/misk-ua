import { createServiceRoleClient } from '@/lib/supabase/server'
import { demoCompanySet } from '@/lib/demo/guard'
import { KSEF_SEND_STALE_MS, refreshKsefStatus } from '@/lib/ksef/send-invoices'

/**
 * Domykanie wysyłek do KSeF w tle (audyt architektury 20.12.2026 A-07): faktury „w trakcie wysyłki” albo
 * „przetwarzane” dłużej niż 10 minut sprawdzamy w KSeF tak samo jak przycisk „Sprawdź status” – pobieramy UPO
 * przyjętych, a o odrzuconych informujemy firmę w powiadomieniach. Wcześniej działo się to tylko po otwarciu
 * faktury, więc odrzucona faktura cykliczna mogła czekać niezauważona.
 */
export async function reconcilePendingKsefSends(
  deadline: number,
  now = Date.now(),
): Promise<{ checked: number; accepted: number; rejected: number; pending: number }> {
  const supabase = createServiceRoleClient()
  const out = { checked: 0, accepted: 0, rejected: 0, pending: 0 }
  const staleBefore = new Date(now - KSEF_SEND_STALE_MS).toISOString()
  // Najdłużej: sesja KSeF żyje 12 h, potem „Sprawdź status” sam rozstrzyga; starsze niż 3 dni zostawiamy ludziom
  const notOlderThan = new Date(now - 3 * 86_400_000).toISOString()
  const { data, error } = await supabase
    .from('sales_invoices')
    .select('id, company_id, number, ksef_status, ksef_sent_at, updated_at')
    .in('ksef_status', ['sending', 'processing'])
    .lt('ksef_sent_at', staleBefore)
    .gt('ksef_sent_at', notOlderThan)
    .order('updated_at', { ascending: true, nullsFirst: true })
    .limit(100)
  if (error) throw new Error(`KSeF w tle: nie udało się odczytać wysyłek: ${error.message}`)
  const rows = data ?? []
  const demo = await demoCompanySet([...new Set(rows.map(r => String(r.company_id)))])
  for (const r of rows) {
    if (Date.now() > deadline) break
    if (demo.has(String(r.company_id))) continue
    out.checked++
    const res = await refreshKsefStatus(String(r.id)).catch(e => ({
      status: String(r.ksef_status),
      message: (e as Error).message,
    }))
    if (res.status === 'accepted') out.accepted++
    else if (res.status === 'rejected' || res.status === 'error') {
      out.rejected++
      await supabase.from('client_notifications').insert({
        company_id: r.company_id,
        title: `KSeF nie przyjął faktury ${r.number ?? ''}`.trim(),
        body: `${res.message ?? 'Sprawdź szczegóły na fakturze.'} Otwórz fakturę: Faktury → Sprzedaż → kolumna „KSeF”.`,
        type: 'system',
        status: 'unread',
        metadata: { kind: 'ksef_send_failed', invoice_id: r.id, link: `/invoices/sales/${r.id}` },
      })
    } else out.pending++
    // Faktury bez zmiany statusu odkładamy na koniec kolejki, żeby kolejny przebieg zaczął od innych
    if (res.status === r.ksef_status)
      await supabase
        .from('sales_invoices')
        .update({ updated_at: new Date().toISOString() })
        .eq('id', String(r.id))
        .eq('ksef_status', String(r.ksef_status))
  }
  return out
}
