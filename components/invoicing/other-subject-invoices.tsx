'use client'

import { APP_LOCALE } from '@/lib/country'
import { notifyListChanged, PURCHASES_CHANGED } from '@/lib/live-list'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { SCROLL_KEY_PURCHASES, useDocLink } from '@/lib/list-scroll'
import { EyeOff, Loader2, ShoppingCart, Users } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { KSEF_SUBJECT_LABEL, type KsefSubject } from '@/lib/ksef/subjects'

interface Row {
  id: string
  invoice_number: string
  issue_date: string | null
  seller_name: string | null
  seller_nip: string | null
  buyer_name: string | null
  gross_amount: number | string
  vat_amount: number | string
  currency: string | null
  subject_type: KsefSubject
}

const money = (v: number | string | null | undefined, c?: string | null) =>
  `${Number(v ?? 0).toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${!c || c === 'UAH' ? 'грн' : c}`

/**
 * Zakupy: faktury z KSeF, w których firma jest „podmiotem innym” albo „podmiotem upoważnionym”.
 * Nie liczą się same jako koszt ani VAT – użytkownik decyduje: „Przenieś do zakupów” albo „Ukryj”.
 */
export function OtherSubjectInvoicesCard({ companyId }: { companyId: string }) {
  const docLink = useDocLink(SCROLL_KEY_PURCHASES)
  const [rows, setRows] = useState<Row[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/ksef/other-subjects?companyId=${encodeURIComponent(companyId)}`, {
        cache: 'no-store',
      })
      if (!res.ok) return setRows([])
      setRows(((await res.json()) as { invoices: Row[] }).invoices ?? [])
    } catch {
      setRows([])
    }
  }, [companyId])
  useEffect(() => {
    load()
  }, [load])

  const decide = async (r: Row, action: 'purchase' | 'hide') => {
    setBusy(r.id)
    try {
      const res = await fetch('/api/ksef/other-subjects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: companyId, id: r.id, action }),
      })
      const j = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) throw new Error(j.error ?? 'Nie udało się zapisać')
      toast.success(
        action === 'purchase' ? `${r.invoice_number} przeniesiona do zakupów` : `${r.invoice_number} ukryta`,
      )
      await load()
      // Lista zakupów niżej ma się odświeżyć z przeniesioną fakturą
      if (action === 'purchase')
        notifyListChanged(PURCHASES_CHANGED, { ids: [r.id], month: r.issue_date?.slice(0, 7) ?? null })
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  if (!rows.length) return null
  return (
    <div className="mb-6 rounded-lg border border-violet-300 bg-violet-50/60 p-4 dark:border-violet-500/40 dark:bg-violet-500/10">
      <h3 className="flex items-center gap-2 font-semibold">
        <Users className="h-4 w-4" /> Podmiot inny i upoważniony <Badge variant="secondary">{rows.length}</Badge>
      </h3>
      <p className="mb-3 text-sm text-muted-foreground">
        Faktury z KSeF, na których firma nie jest nabywcą, tylko np. odbiorcą, płatnikiem albo podmiotem upoważnionym.
        Nie liczą się same jako koszt ani VAT do odliczenia. Sprawdź fakturę i wybierz „Przenieś do zakupów” albo
        „Ukryj”.
      </p>
      <ul className="divide-y rounded-md border bg-background">
        {rows.map(r => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">
                {r.seller_name ?? r.seller_nip ?? 'Sprzedawca'} · {money(r.gross_amount, r.currency)}
                <Badge variant="outline" className="ml-2 border-violet-400 text-violet-700 dark:text-violet-300">
                  {KSEF_SUBJECT_LABEL[r.subject_type] ?? r.subject_type}
                </Badge>
              </p>
              <p className="truncate text-xs text-muted-foreground">
                {[
                  r.invoice_number,
                  r.buyer_name ? `nabywca: ${r.buyer_name}` : null,
                  r.issue_date ? new Date(r.issue_date + 'T12:00:00').toLocaleDateString(APP_LOCALE) : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="ghost" asChild>
                <Link {...docLink(`/ksef/${r.id}?from=invoices`)}>Podgląd</Link>
              </Button>
              <Button size="sm" variant="outline" disabled={busy === r.id} onClick={() => decide(r, 'hide')}>
                <EyeOff className="mr-1 h-4 w-4" /> Ukryj
              </Button>
              <Button
                size="sm"
                disabled={busy === r.id}
                onClick={() => decide(r, 'purchase')}
                title="Faktura trafi do zakupów: koszt i VAT jak zwykła faktura zakupowa"
              >
                {busy === r.id ? (
                  <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                ) : (
                  <ShoppingCart className="mr-1 h-4 w-4" />
                )}
                Przenieś do zakupów
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
