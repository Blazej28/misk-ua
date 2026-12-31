'use client'

import { useEffect, useState } from 'react'
import { Check, Percent } from 'lucide-react'
import { APP_LOCALE } from '@/lib/country'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { formatPct, OFFICE_ALL_INCLUDED, OFFICE_PAYMENT_TERM, officePricingTexts, plDate } from '@/lib/pricing/office'
import type { OfficeFee } from '@/lib/office-commission/office-fee'
import { isCorrectionKind } from '@/lib/invoicing/kinds'

const money = (n: number, c = 'UAH') =>
  new Intl.NumberFormat(APP_LOCALE, { style: 'currency', currency: c }).format(n || 0)

const PAYMENT: Record<string, string> = { paid: 'zapłacona', unpaid: 'do zapłaty', partial: 'częściowo zapłacona' }

/** Klucz „informacja o zasadach już pokazana” (raz na przeglądarkę i konto). */
const SEEN_KEY = 'misk-office-fee-info-v1'

/**
 * Panel księgowej → karta „Twoja opłata za MiSK” (Właściciel i Administrator biura): stawka (promocja 5,5% albo 11%)
 * i do kiedy trwa promocja, suma faktur biura dla klientów w tym miesiącu, należna opłata i faktury MiSK za opłatę.
 * Przy pierwszym wejściu biura – okno z zasadami opłaty i promocją.
 */
export function OfficeFeeCard() {
  const [offices, setOffices] = useState<OfficeFee[]>([])
  const [info, setInfo] = useState(false)
  useEffect(() => {
    fetch('/api/office/oplata-misk', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : { offices: [] }))
      .then(j => {
        const list: OfficeFee[] = j.offices ?? []
        setOffices(list)
        try {
          if (list.length && !window.localStorage.getItem(SEEN_KEY)) setInfo(true)
        } catch {
          /* brak localStorage – bez okna */
        }
      })
      .catch(() => setOffices([]))
  }, [])
  if (!offices.length) return null
  const closeInfo = () => {
    setInfo(false)
    try {
      window.localStorage.setItem(SEEN_KEY, new Date().toISOString())
    } catch {
      /* nic */
    }
  }
  const first = offices[0]
  const t = officePricingTexts()
  return (
    <>
      {offices.map(o => (
        <Card key={o.companyId}>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-2 text-lg">
              <Percent className="h-5 w-5" /> Twoja opłata za MiSK
              {offices.length > 1 && <span className="text-sm font-normal text-muted-foreground">{o.name}</span>}
            </CardTitle>
            <CardDescription>
              Płacisz {formatPct(o.targetPct)}% tylko od tego, co sam zafakturujesz klientom w MiSK. Bez opłat za
              klienta i za stanowisko.{' '}
              <button type="button" className="text-primary hover:underline" onClick={() => setInfo(true)}>
                Zasady
              </button>
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-lg border p-3">
                <p className="text-xs text-muted-foreground">Twoja stawka</p>
                <p className="text-2xl font-bold">{formatPct(o.pct)}%</p>
                {o.promo?.active ? (
                  <p className="text-xs text-emerald-700 dark:text-emerald-400">
                    promocja do {plDate(o.promo.lastDay)}, potem {formatPct(o.targetPct)}%
                  </p>
                ) : null}
              </div>
              <div className="rounded-lg border p-3">
                <p className="text-xs text-muted-foreground">Twoje faktury dla klientów w tym miesiącu (netto)</p>
                <p className="text-2xl font-bold">{money(o.invoiced, o.currency)}</p>
                <p className="text-xs text-muted-foreground">faktur: {o.invoiceCount}</p>
                {o.missingRate > 0 && (
                  <p className="text-xs text-amber-700 dark:text-amber-400">
                    bez kursu waluty: {o.missingRate} – uzupełnij kurs na fakturze
                  </p>
                )}
              </div>
              <div className="rounded-lg border p-3">
                <p className="text-xs text-muted-foreground">Opłata za ten miesiąc (netto)</p>
                <p className="text-2xl font-bold">{money(o.due, o.currency)}</p>
                {o.due < 0 && (
                  <p className="text-xs text-emerald-700 dark:text-emerald-400">na Twoją korzyść (korekty)</p>
                )}
                {o.credited > 0 && (
                  <p className="text-xs text-muted-foreground">
                    obciążenia {money(o.charged, o.currency)}, uznania {money(o.credited, o.currency)}
                  </p>
                )}
                {!o.charging && (
                  <p className="text-xs text-muted-foreground">
                    {o.startsLater
                      ? `MiSK nalicza opłatę od faktur z datą od ${plDate(o.startDate)}`
                      : 'MiSK jeszcze nie nalicza opłaty – dostaniesz informację o starcie'}
                  </p>
                )}
              </div>
            </div>
            <div>
              <p className="mb-1 text-sm font-medium">Faktury za opłatę z MiSK</p>
              {o.invoices.length ? (
                <ul className="divide-y text-sm">
                  {o.invoices.map(i => (
                    <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                      <span>
                        {i.link ? (
                          <a
                            href={i.link}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-primary hover:underline"
                          >
                            {i.number ?? 'faktura'}
                          </a>
                        ) : (
                          (i.number ?? 'faktura')
                        )}
                        {isCorrectionKind(i.kind) ? ' (korekta)' : ''}
                        <span className="ml-2 text-xs text-muted-foreground">
                          {i.issueDate ? plDate(i.issueDate) : ''}
                          {i.dueDate &&
                          i.paymentStatus !== 'paid' &&
                          i.status !== 'cancelled' &&
                          !isCorrectionKind(i.kind)
                            ? `, termin ${plDate(i.dueDate)}`
                            : ''}
                        </span>
                      </span>
                      <span className="flex items-center gap-2">
                        {money(i.gross, o.currency)} brutto
                        {i.status === 'cancelled' ? (
                          <Badge variant="outline">anulowana</Badge>
                        ) : (
                          <Badge variant={i.paymentStatus === 'paid' ? 'secondary' : 'outline'}>
                            {PAYMENT[i.paymentStatus] ?? i.paymentStatus}
                          </Badge>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">Jeszcze nie ma faktur za opłatę.</p>
              )}
            </div>
          </CardContent>
        </Card>
      ))}

      <Dialog open={info} onOpenChange={o => (o ? setInfo(true) : closeInfo())}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Ile kosztuje MiSK dla biura</DialogTitle>
            <DialogDescription>{t.sloganLong}</DialogDescription>
          </DialogHeader>
          {/* Cena na pomarańczowo: biuro zarabia, zanim zapłaci (21.12.2026) */}
          <div className="rounded-xl bg-gradient-to-br from-orange-500 to-orange-700 p-4 text-white shadow-lg shadow-orange-600/25">
            <p className="text-5xl font-extrabold leading-none">{formatPct(first.targetPct)}%</p>
            <p className="mt-2 font-semibold">netto tylko od faktur, które wystawisz w MiSK swoim klientom</p>
            <p className="mt-1 text-sm text-orange-50">KPiR, ryczałt, pełna księgowość, kadry, PIT, dowolna usługa</p>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="rounded-xl border-2 border-orange-500 p-3">
              <p className="text-xl font-extrabold text-orange-700 dark:text-orange-400">0 грн za klienta</p>
              <p className="text-xs text-muted-foreground">bez minimum, limitu i opłaty za stanowisko</p>
            </div>
            <div className="rounded-xl border-2 border-orange-500 p-3">
              <p className="text-xl font-extrabold text-orange-700 dark:text-orange-400">0 грн za biuro</p>
              <p className="text-xs text-muted-foreground">konto biura i wszyscy księgowi</p>
            </div>
          </div>
          <ul className="space-y-1.5 text-sm">
            <li className="flex gap-1.5">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-orange-700 dark:text-orange-400" />
              Klient, któremu w danym miesiącu nie wystawisz faktury, nic nie kosztuje.
            </li>
            <li className="flex gap-1.5">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-orange-700 dark:text-orange-400" />
              <span>
                Korekta faktury zmienia opłatę o ten sam procent różnicy, który był przy pierwotnej fakturze, anulowanie
                faktury cofa opłatę. Fakturę za opłatę MiSK wystawia od razu.
              </span>
            </li>
            {[OFFICE_ALL_INCLUDED, OFFICE_PAYMENT_TERM].map(x => (
              <li key={x} className="flex gap-1.5">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-orange-700 dark:text-orange-400" />
                {x}
              </li>
            ))}
            {first.promo?.active && (
              <li className="flex gap-1.5 font-medium">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-orange-700 dark:text-orange-400" />
                <span>
                  Masz promocję: do {plDate(first.promo.lastDay)} płacisz {formatPct(first.promo.pct)}%, potem
                  automatycznie {formatPct(first.targetPct)}%.
                </span>
              </li>
            )}
          </ul>
          <DialogFooter>
            <Button onClick={closeInfo}>Rozumiem</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
