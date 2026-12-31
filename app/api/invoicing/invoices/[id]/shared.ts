import { createServiceRoleClient } from '@/lib/supabase/server'

export async function loadInvoice(id: string) {
  const supabase = createServiceRoleClient()
  const { data } = await supabase.from('sales_invoices').select('*').eq('id', id).maybeSingle()
  return data as
    | (Record<string, unknown> & { id: string; company_id: string; status: string; ksef_status: string; kind: string })
    | null
}
