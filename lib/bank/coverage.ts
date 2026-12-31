import { APP_LOCALE } from '@/lib/country'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { noInvoiceReason } from './purchase-rank'
import { plural } from './text'
import { round2 } from '@/lib/utils'

export interface CoverageTx {
  id: string
  amount: number
  matched_amount: number
  status: string
  title: string | null
  counterparty_name: string | null
}

/** Operacja „bez pokrycia”: nie jest (w całości) powiązana z fakturą, nie jest pominięta i nie należy do grupy bez faktur (ZUS, podatki…). */
export function isUncovered(t: CoverageTx) {
  if (t.status === 'ignored') return false
  if (Math.abs(t.amount) - t.matched_amount <= 0.005) return false
  return noInvoiceReason(t) === null
}

export function summarizeUncovered(txs: CoverageTx[]) {
  const list = txs.filter(isUncovered)
  const out = list.filter(t => t.amount < 0)
  const inc = list.filter(t => t.amount > 0)
  const sum = (l: CoverageTx[]) => round2(l.reduce((s, t) => s + Math.abs(t.amount) - t.matched_amount, 0))
  return {
    count: list.length,
    outgoing: out.length,
    outgoingSum: sum(out),
    incoming: inc.length,
    incomingSum: sum(inc),
  }
}

const pln = (n: number) => n.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** Powiadomienie (dzwonek) o operacjach bez pokrycia w fakturach po wgraniu wyciągu. */
export async function notifyUncovered(opts: {
  companyId: string
  importId: string
  fileName: string
  txs: CoverageTx[]
  currency: string
}) {
  const s = summarizeUncovered(opts.txs)
  if (!s.count) return s
  const parts: string[] = []
  if (s.outgoing)
    parts.push(
      `${s.outgoing} ${plural(s.outgoing, 'wydatek', 'wydatki', 'wydatków')} na ${pln(s.outgoingSum)} ${opts.currency} bez faktury zakupowej`,
    )
  if (s.incoming)
    parts.push(
      `${s.incoming} ${plural(s.incoming, 'wpływ', 'wpływy', 'wpływów')} na ${pln(s.incomingSum)} ${opts.currency} bez faktury sprzedaży`,
    )
  const row = {
    company_id: opts.companyId,
    title: `Wyciąg: ${s.count} ${plural(s.count, 'operacja', 'operacje', 'operacji')} bez pokrycia w fakturach`,
    body: `W wyciągu ${opts.fileName}: ${parts.join(' i ')}. Dopasuj je do faktur albo pomiń, jeśli faktura nie jest potrzebna.`,
    type: 'bank_uncovered',
    status: 'unread',
    metadata: {
      kind: 'bank_uncovered',
      import_id: opts.importId,
      ...s,
      link: `/invoices/bank?filter=uncovered&import=${opts.importId}`,
    },
  }
  const supabase = createServiceRoleClient()
  const { error } = await supabase.from('client_notifications').insert(row)
  // Baza bez migracji 019 nie zna typu 'bank_uncovered'
  if (error) await supabase.from('client_notifications').insert({ ...row, type: 'system' })
  return s
}
