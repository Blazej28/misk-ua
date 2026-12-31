'use client'

import { Copy, Check, ExternalLink } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { monthLabel } from '@/lib/months'
import { toast } from 'sonner'
import { pln, plDate } from '@/components/client-dashboard/client-dashboard-model'
import type { ClientDashboardState } from './use-client-dashboard'

export function ClientPaymentDialog({ a }: { a: ClientDashboardState }) {
  const { month, openPaymentModal, setOpenPaymentModal, copiedField, modalTax, copy } = a
  return (
    <Dialog open={!!openPaymentModal} onOpenChange={open => !open && setOpenPaymentModal(null)}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Płatność {modalTax?.label}</DialogTitle>
          <DialogDescription>{monthLabel(month)}</DialogDescription>
        </DialogHeader>

        {modalTax && (
          <div className="space-y-4">
            <div className="rounded-xl border border-sky-200 bg-sky-50 p-4 dark:border-sky-500/30 dark:bg-sky-500/10">
              <p className="mb-1 text-sm text-muted-foreground">Kwota do zapłaty</p>
              <div className="flex items-center justify-between">
                <p className="text-2xl font-bold tabular-nums">
                  {pln(Math.max(0, modalTax.amount - modalTax.paidAmount))}
                </p>
                <Button
                  aria-label="Zatwierdź"
                  size="icon"
                  variant="ghost"
                  className="h-7 w-7"
                  onClick={() =>
                    copy(
                      'amount',
                      Math.max(0, modalTax.amount - modalTax.paidAmount)
                        .toFixed(2)
                        .replace('.', ','),
                    )
                  }
                >
                  {copiedField === 'amount' ? (
                    <Check className="h-3.5 w-3.5 text-green-700 dark:text-green-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </Button>
              </div>
            </div>

            <div>
              <p className="mb-1 text-sm text-muted-foreground">Termin płatności</p>
              <p className="font-semibold">{plDate(modalTax.due)}</p>
            </div>

            {modalTax.account && (
              <div>
                <p className="mb-1 text-sm text-muted-foreground">Rachunek od księgowej</p>
                <div className="flex items-center justify-between gap-2">
                  <p className="font-mono text-sm font-semibold">{modalTax.account}</p>
                  <Button
                    aria-label="Zatwierdź"
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7"
                    onClick={() => copy('account', modalTax.account!.replace(/\s/g, ''))}
                  >
                    {copiedField === 'account' ? (
                      <Check className="h-3.5 w-3.5 text-green-700 dark:text-green-400" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </Button>
                </div>
              </div>
            )}

            <div className="space-y-2 rounded-xl border bg-muted/40 p-3 text-sm">
              <p>
                Реквізити рахунку Держказначейства для сплати ({modalTax.label}) є в Електронному кабінеті платника в
                розділі «Стан розрахунків з бюджетом». Рахунки відрізняються за областю і видом платежу, тому звірте їх
                перед оплатою.
              </p>
              <a
                href="https://cabinet.tax.gov.ua"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
              >
                Електронний кабінет платника <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>

            <div className="flex gap-2">
              <Button
                className="flex-1"
                onClick={() => {
                  toast.success('Dziękujemy! Księgowa zobaczy płatność po zaksięgowaniu wyciągu.')
                  setOpenPaymentModal(null)
                }}
              >
                <Check className="mr-2 h-4 w-4" />
                Zapłacone
              </Button>
              <Button variant="outline" className="flex-1" onClick={() => setOpenPaymentModal(null)}>
                Zamknij
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
