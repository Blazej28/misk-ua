import { createHash } from 'node:crypto'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { issueInvoice } from './invoice-service'

/**
 * Ponowione „Wystaw fakturę” (zerwane połączenie, druga karta): próba z tym samym kluczem oddaje fakturę zapisaną
 * za pierwszym razem zamiast tworzyć drugą.
 */
interface SavedInvoice {
  id: string
  status: string
  number: string | null
  request_hash: string | null
  created_at: string
}

/** Treść formularza bez pól, które zmieniają się między kliknięciami (potwierdzenia, „zapisz” albo „wystaw”). */
export function invoiceRequestHash(raw: object): string {
  const {
    request_key: _key,
    issue: _issue,
    similar_confirm: _similar,
    vat_confirm: _vat,
    classification_confirm: _class,
    classification_request: _request,
    office_service: _service,
    ...content
  } = raw as Record<string, unknown>
  return createHash('sha256').update(JSON.stringify(content)).digest('hex')
}

export async function savedByKey(companyId: string, key: string): Promise<SavedInvoice | null> {
  const { data, error } = await createServiceRoleClient()
    .from('sales_invoices')
    .select('id, status, number, request_hash, created_at')
    .eq('company_id', companyId)
    .eq('request_key', key)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return data as SavedInvoice | null
}

type RepeatResult = { status: number; body: Record<string, unknown> }

export async function repeatedSave(
  companyId: string,
  key: string,
  saved: SavedInvoice,
  o: { hash: string; issue: boolean; userId: string; waitMs?: number },
): Promise<RepeatResult> {
  const issued = (s: SavedInvoice) => s.status === 'issued' && !!s.number
  if (saved.status === 'cancelled')
    return { status: 409, body: { error: 'Ta faktura została już zapisana i anulowana. Otwórz nowy formularz' } }
  if (saved.request_hash !== o.hash)
    return {
      status: 409,
      body: {
        id: saved.id,
        issued: issued(saved),
        error: issued(saved)
          ? `Ta faktura jest już wystawiona jako ${saved.number}. Ostatnich zmian nie zapisano, można je wprowadzić korektą`
          : 'Ta faktura jest już zapisana jako szkic. Ostatnie zmiany wprowadź w szkicu',
      },
    }
  if (!o.issue || issued(saved)) return { status: 200, body: done(saved) }
  // Pierwsze żądanie może jeszcze zapisywać pozycje i wystawiać: czekamy na jego numer
  const wait = o.waitMs ?? 500
  for (let i = 0; i < 20 && Date.now() - new Date(saved.created_at).getTime() < 20_000; i++) {
    await new Promise(r => setTimeout(r, wait))
    const cur = await savedByKey(companyId, key)
    if (!cur) return { status: 409, body: { error: 'Nie udało się zapisać faktury. Spróbuj ponownie' } }
    if (issued(cur)) return { status: 200, body: done(cur) }
  }
  const r = await issueInvoice(saved.id, o.userId)
  if ('error' in r)
    return { status: 409, body: { id: saved.id, error: `Zapisano szkic, ale nie wystawiono: ${r.error}` } }
  return { status: 200, body: { id: saved.id, number: r.number, repeated: true } }
}

const done = (s: SavedInvoice) => ({ id: s.id, ...(s.number ? { number: s.number } : {}), repeated: true })

/** Faktury dla tego samego nabywcy, na tę samą kwotę i z tego samego dnia: możliwy drugi raz ten sam dokument. */
export async function similarInvoices(row: Record<string, unknown>, key: string): Promise<string[]> {
  const [column, value] = row.buyer_nip
    ? ['buyer_nip', String(row.buyer_nip)]
    : ['buyer_name', String(row.buyer_name ?? '')]
  const { data, error } = await createServiceRoleClient()
    .from('sales_invoices')
    .select('number, status, request_key')
    .eq('company_id', String(row.company_id))
    .eq('kind', String(row.kind))
    .eq('issue_date', String(row.issue_date))
    .eq('gross_total', Number(row.gross_total))
    .neq('status', 'cancelled')
    .eq(column, value)
    .limit(4)
  if (error) throw new Error(error.message)
  // Wiersz z naszym kluczem to ta sama próba zapisywana właśnie przez pierwsze żądanie (rozstrzyga ją unikalny indeks)
  return (data ?? [])
    .filter(i => i.request_key !== key)
    .slice(0, 3)
    .map(i => (i.status === 'draft' ? 'szkic' : String(i.number ?? 'bez numeru')))
}
