'use client'

import { APP_LOCALE } from '@/lib/country'
import { useEffect, useState } from 'react'
import { Check, Copy, Landmark, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { AccountChangeNotice, AccountNotCheckedNotice } from '@/components/invoicing/account-change-notice'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { purchaseTransferTitle } from '@/lib/bank/elixir'
import { outsideKsef } from '@/lib/invoicing/misk-delivery-core'
import { parseFaXml } from '@/lib/ksef/fa-xml'
import type { KsefImportedInvoice } from '@/lib/types'
import { PersonOverlapBanner } from '@/components/hr/person-overlaps'

interface PayData {
  accounts: { number?: string; bank?: string }[]
  address: string | null
  /** Mechanizm podzielonej płatności (P_18A = 1 w XML) */
  mpp: boolean
  /** Rachunki z faktury inne niż te, na które już płaciliśmy (końcówki); null = nie udało się sprawdzić */
  changed: { account: string; previous: string[] }[] | null
}

async function loadAccountCheck(invoiceId: string): Promise<PayData['changed']> {
  try {
    const r = await fetch(`/api/ksef/inbox/${invoiceId}/account-check`)
    const d = (await r.json()) as { checked?: boolean; changed?: { account: string; previous: string[] }[] }
    return r.ok && d.checked ? (d.changed ?? []) : null
  } catch {
    return null
  }
}

const fmtAccount = (n: string) => {
  const d = n.replace(/\s+/g, '')
  return /^\d{26}$/.test(d) ? `${d.slice(0, 2)} ${d.slice(2).replace(/(\d{4})(?=\d)/g, '$1 ')}` : n
}
const money = (v: number) => v.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/**
 * „Zapłać” przy fakturze zakupu: dane do przelewu z faktury KSeF (rachunek sprzedawcy, kwota, tytuł)
 * do skopiowania w banku. Później w tym miejscu będzie zlecenie przelewu prosto z banku.
 */
export function PurchasePayDialog({
  invoice,
  open,
  onOpenChange,
  onMarkPaid,
}: {
  invoice: KsefImportedInvoice
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Oznacza fakturę jako zapłaconą (po zleceniu przelewu w banku) */
  onMarkPaid?: () => void
}) {
  const [data, setData] = useState<PayData | null>(null)
  const [loading, setLoading] = useState(false)
  const [copied, setCopied] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    let off = false
    setLoading(true)
    setData(null)
    fetch(`/api/ksef/inbox/${invoice.id}/xml`)
      .then(async r => {
        if (!r.ok) throw new Error()
        const xml = await r.text()
        const fa = parseFaXml(xml)
        const s = fa.seller
        const accounts = (fa.payment?.accounts ?? []).filter(a => a.number)
        // Numer do skopiowania pokazujemy dopiero razem z wynikiem sprawdzenia (po zapisaniu treści faktury w bazie)
        const changed = accounts.length ? await loadAccountCheck(invoice.id) : []
        if (!off)
          setData({
            accounts,
            changed,
            address: [s?.address1, s?.address2].filter(Boolean).join(', ') || null,
            mpp: /<(?:\w+:)?P_18A>\s*1\s*</.test(xml),
          })
      })
      .catch(() => !off && setData({ accounts: [], address: null, mpp: false, changed: [] }))
      .finally(() => !off && setLoading(false))
    return () => {
      off = true
    }
  }, [open, invoice.id])

  const left = Math.max(0, Math.round((Number(invoice.gross_amount) - Number(invoice.paid_amount ?? 0)) * 100) / 100)
  const vat = Math.round(Number(invoice.vat_amount ?? 0) * 100) / 100
  const currency = invoice.currency || 'UAH'
  const title = `Оплата за рахунок № ${invoice.invoice_number}`

  const copy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(key)
      setTimeout(() => setCopied(c => (c === key ? null : c)), 1500)
    } catch {
      toast.error('Nie udało się skopiować – zaznacz tekst i skopiuj ręcznie')
    }
  }

  const Row = ({ k, label, value, display }: { k: string; label: string; value: string; display?: string }) => (
    <div className="flex items-start justify-between gap-3 rounded-md border p-2.5">
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="break-all font-medium">{display ?? value}</p>
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-8 w-8 shrink-0"
        onClick={() => copy(k, value)}
        aria-label={`Kopiuj: ${label}`}
      >
        {copied === k ? (
          <Check className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
        ) : (
          <Copy className="h-4 w-4" />
        )}
      </Button>
    </div>
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg" onClick={e => e.stopPropagation()}>
        <DialogHeader>
          <DialogTitle>Zapłać fakturę {invoice.invoice_number}</DialogTitle>
          <DialogDescription>
            Skopiuj dane do przelewu w swoim banku. Wkrótce przelew zlecisz stąd bezpośrednio.
          </DialogDescription>
        </DialogHeader>
        <PersonOverlapBanner companyId={invoice.company_id} invoiceId={invoice.id} pay />
        {loading ? (
          <div className="flex h-32 items-center justify-center text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
          </div>
        ) : (
          <div className="grid gap-2 text-sm">
            <Row k="name" label="Odbiorca" value={invoice.seller_name} />
            {data?.address && <Row k="addr" label="Adres odbiorcy" value={data.address} />}
            {data?.changed?.map(c => (
              <AccountChangeNotice key={c.account} account={c.account} previous={c.previous} />
            ))}
            {data && !data.changed && <AccountNotCheckedNotice />}
            {data?.accounts.length ? (
              data.accounts.map((a, i) => (
                <Row
                  key={i}
                  k={`acc${i}`}
                  label={`Numer rachunku${a.bank ? ` (${a.bank})` : ''}`}
                  value={(a.number ?? '').replace(/\s+/g, '')}
                  display={fmtAccount(a.number ?? '')}
                />
              ))
            ) : (
              <p className="rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs">
                Faktura nie podaje numeru rachunku. Sprawdź go u sprzedawcy lub na wydruku faktury.
              </p>
            )}
            <Row
              k="amount"
              label={invoice.payment_status === 'partial' ? 'Kwota (pozostało do zapłaty)' : 'Kwota'}
              value={money(left).replace(/\s/g, '')}
              display={`${money(left)} ${currency}`}
            />
            <Row k="title" label="Tytuł przelewu" value={title} />
            {data?.mpp && (
              <p className="rounded-md border border-sky-500/40 bg-sky-500/10 p-2.5 text-xs">
                Faktura z adnotacją „mechanizm podzielonej płatności”: zapłać przelewem MPP (komunikat VAT). Kwota VAT:{' '}
                {money(vat)} {currency}, NIP sprzedawcy: {invoice.seller_nip}.
              </p>
            )}
            {invoice.seller_nip && <Row k="nip" label="NIP sprzedawcy" value={invoice.seller_nip} />}
          </div>
        )}
        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Zamknij
          </Button>
          {onMarkPaid && invoice.payment_status !== 'paid' && (
            <Button
              onClick={() => {
                onMarkPaid()
                onOpenChange(false)
              }}
            >
              <Landmark className="mr-2 h-4 w-4" /> Zapłacone, oznacz
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
