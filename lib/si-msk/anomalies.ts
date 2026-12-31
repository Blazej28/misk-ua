import { tool } from 'ai'
import { bankVisibility, filterTxQuery } from '@/lib/bank/accountant-visibility'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AT } from '@/lib/si-msk/assistant-actions-texts'
import type { MiskaAssistantAction } from '@/lib/si-msk/assistant-actions-core'
import { collectAnomalies, type Anomaly, type AnomalyPurchase, type AnomalyTx } from '@/lib/si-msk/anomalies-core'
import { allRows } from '@/lib/supabase/fetch-all'

/**
 * Etap 5 MiSKi: „czy coś się nie zgadza?” – duble faktur zakupu, nietypowe kwoty, nowe konto odbiorcy przelewu.
 * Tylko odczyt; „to w porządku” zapisuje klucz w miska_anomaly_dismissed (w czacie „Cofnij”). Plik identyczny w PL, SK i UA.
 */

const iso = (d: Date) => d.toISOString().slice(0, 10)

export async function detectAnomalies(
  supabase: SupabaseClient,
  o: { companyId: string; sections: readonly string[]; days?: number; role?: string | null },
  now = new Date(),
): Promise<Anomaly[]> {
  // Księgowa nie widzi operacji z rachunków ukrytych przez właściciela
  const vis = await bankVisibility(o.companyId, { role: o.role ?? null })
  const since = iso(new Date(now.getTime() - (o.days ?? 30) * 86400000))
  const yearAgo = iso(new Date(now.getTime() - 400 * 86400000))
  const [p, t, d] = await Promise.all([
    o.sections.includes('costs')
      ? allRows(
          supabase
            .from('ksef_imported_invoices')
            .select('id, seller_nip, seller_name, invoice_number, issue_date, created_at, gross_amount, currency')
            .eq('company_id', o.companyId)
            .eq('subject_type', 'Subject2')
            .neq('review_status', 'hidden')
            .gte('issue_date', yearAgo)
            .order('issue_date', { ascending: false }),
        )
      : Promise.resolve({ data: [] as AnomalyPurchase[], error: null }),
    o.sections.includes('taxes')
      ? allRows(
          filterTxQuery(
            supabase
              .from('bank_transactions')
              .select('id, booking_date, amount, currency, counterparty_name, counterparty_account')
              .eq('company_id', o.companyId)
              .lt('amount', 0)
              .gte('booking_date', yearAgo),
            vis,
          ).order('booking_date', { ascending: false }),
        )
      : Promise.resolve({ data: [] as AnomalyTx[], error: null }),
    allRows(supabase.from('miska_anomaly_dismissed').select('key').eq('company_id', o.companyId), {
      key: ['company_id', 'key'],
    }),
  ])
  return collectAnomalies({
    purchases: (p.error ? [] : (p.data ?? [])) as AnomalyPurchase[],
    txs: (t.error ? [] : (t.data ?? [])) as AnomalyTx[],
    since,
    dismissed: new Set(d.error ? [] : (d.data ?? []).map(r => String(r.key))),
  })
}

export function anomaliesText(list: Anomaly[]): string {
  if (!list.length)
    return 'Nic nietypowego w ostatnich 30 dniach (duble faktur, nietypowe kwoty, nowe konta odbiorców).'
  return [
    `${list.length} rzeczy do sprawdzenia:`,
    ...list.slice(0, 10).map(a => `- [klucz ${a.key}] ${a.date}: ${a.text}${a.link ? ` (link ${a.link})` : ''}`),
  ].join('\n')
}

export async function dismissAnomaly(
  supabase: SupabaseClient,
  companyId: string,
  userId: string,
  key: string,
): Promise<boolean> {
  const k = key.trim().slice(0, 200)
  if (!/^(dup|amt|acct):/.test(k)) return false
  const { error } = await supabase
    .from('miska_anomaly_dismissed')
    .upsert({ company_id: companyId, key: k, dismissed_by: userId, dismissed_at: new Date().toISOString() })
  if (error) throw new Error(error.message)
  return true
}

export async function restoreAnomaly(supabase: SupabaseClient, companyId: string, key: string): Promise<void> {
  const { error } = await supabase
    .from('miska_anomaly_dismissed')
    .delete()
    .eq('company_id', companyId)
    .eq('key', key.slice(0, 200))
  if (error) throw new Error(error.message)
}

export function anomalyTool(o: {
  supabase: SupabaseClient
  companyId: string
  userId: string
  sections: readonly string[]
  actions: MiskaAssistantAction[]
  role?: string | null
}) {
  return tool({
    description:
      'Sprawdza, czy w danych firmy z ostatnich 30 dni coś się nie zgadza: możliwe duble faktur zakupu (ten sam numer albo ta sama kwota i dzień), ' +
      'nietypowo wysoka kwota od stałego dostawcy, przelew na nowy numer konta odbiorcy (ostrzeżenie przed oszustwem). Użyj przy „czy coś się nie zgadza”, „czy są duble”, ' +
      '„co podejrzanego”. akcja „w_porzadku” z kluczem z listy = osoba potwierdza, że to w porządku (więcej nie pokazujesz; w czacie „Cofnij”). Odpowiadaj krótko, najważniejsze najpierw.',
    inputSchema: z.object({
      akcja: z.enum(['lista', 'w_porzadku']),
      klucz: z.string().max(200).optional().nullable().describe('klucz z listy (dla „w_porzadku”)'),
    }),
    execute: async ({ akcja, klucz }) => {
      if (akcja === 'w_porzadku') {
        if (!klucz) return { ok: false, blad: 'Najpierw pobierz listę i podaj klucz.' }
        if (!(await dismissAnomaly(o.supabase, o.companyId, o.userId, klucz))) return { ok: false, blad: 'Zły klucz.' }
        o.actions.push({ type: 'undoable', op: 'anomaly', arg: klucz, companyId: o.companyId, label: AT.anomalyOk })
        return { ok: true, uwaga: 'Zapisane jako w porządku. W czacie jest „Cofnij”.' }
      }
      return anomaliesText(
        await detectAnomalies(o.supabase, { companyId: o.companyId, sections: o.sections, role: o.role }),
      )
    },
  })
}
