'use client'

import { APP_LOCALE } from '@/lib/country'
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import {
  Building2,
  Calculator,
  ChevronDown,
  ChevronRight,
  Loader2,
  PenLine,
  Receipt,
  Repeat,
  Search,
} from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { withCompany } from '@/lib/company-link'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { useFeature } from '@/lib/feature-flags/client'
import { InfoTip } from '@/components/personal/info-tip'
import { api } from '@/lib/http/client'
import { ServiceFeeDialog } from '@/components/invoicing/service-fee-dialog'
import { OfficeCompanyBar, useOfficeCompany } from '@/lib/office/use-office-company'
import type { OfficeClientInvoicing } from '@/lib/office/office-invoicing'
import { todayInCountry } from '@/lib/today'

const FREQ: Record<string, string> = {
  monthly: 'щомісяця',
  quarterly: 'щокварталу',
  yearly: 'щороку',
  weekly: 'щотижня',
}
const zl = (n: number, cur = 'UAH') =>
  `${n.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur === 'UAH' ? 'грн' : cur}`
const date = (d: string | null) => (d ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : '—')
// Ten sam klucz co w oknie faktury cyklicznej: wystawcą od razu firma biura
const SELLER_KEY = 'sk-service-fee-seller'

/**
 * Panel biura → „Fakturowanie biura”: faktury, które biuro wystawia klientom za obsługę, i faktury cykliczne –
 * osobno dla każdego klienta. Wystawcą jest zawsze firma biura (nie firma klienta wybrana w menu).
 */
function OfficeInvoicing() {
  const router = useRouter()
  const { userCompanies, setActiveCompany } = useApp()
  const officeState = useOfficeCompany()
  const office = officeState.office
  const [rows, setRows] = useState<OfficeClientInvoicing[] | null>(null)
  const specs = useFeature('office_billing_v2')
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [feeFor, setFeeFor] = useState<OfficeClientInvoicing | null>(null)
  // ?cennik=<firma klienta> (z faktury biura „Ustaw cennik klienta”): od razu okno cennika
  const sp = useSearchParams()
  const priceFor = sp?.get('cennik') ?? null
  const [priceOpened, setPriceOpened] = useState(false)
  useEffect(() => {
    if (!priceFor || priceOpened || !rows) return
    const c = rows.find(r => r.id === priceFor)
    setPriceOpened(true)
    if (c) openFee(c)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [priceFor, priceOpened, rows])

  const load = useCallback(async () => {
    if (!office) return
    setRows(null)
    try {
      const d = await api<{ clients: OfficeClientInvoicing[] }>(
        `/api/office/invoicing?office=${encodeURIComponent(office.id)}`,
      )
      setRows(d.clients)
    } catch (e) {
      toast.error((e as Error).message)
      setRows([])
    }
  }, [office])
  useEffect(() => {
    load()
  }, [load])

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = rows ?? []
    return q ? list.filter(c => c.name.toLowerCase().includes(q) || (c.nip ?? '').includes(q)) : list
  }, [rows, query])
  const totals = useMemo(
    () =>
      (rows ?? []).reduce(
        (a, c) => ({
          unpaid: a.unpaid + c.unpaid,
          overdue: a.overdue + c.overdue,
          recurring: a.recurring + c.schedules.filter(s => s.active).length,
        }),
        { unpaid: 0, overdue: 0, recurring: 0 },
      ),
    [rows],
  )

  // Przejście do faktur biura: przełącza firmę w menu na firmę biura („Pracujesz w firmie” = biuro)
  const goAsOffice = (href: string) => {
    if (!office) return
    const c = userCompanies.find(x => x.id === office.id)
    // Biuro, w którym osoba jest tylko Właścicielem, nie jest na liście Trybu księgowej: otwieramy je linkiem z firmą
    // (program przechodzi wtedy do Trybu użytkownika). Bez tego faktura powstawałaby w firmie klienta.
    if (!c) return window.location.assign(withCompany(href, office.id))
    setActiveCompany(c)
    router.push(href)
  }
  const openFee = (c: OfficeClientInvoicing) => {
    if (office) {
      try {
        localStorage.setItem(SELLER_KEY, office.id)
      } catch {}
    }
    setFeeFor(c)
  }
  const toggle = (id: string) =>
    setOpen(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <h1 className="flex items-center gap-2 text-2xl font-bold">
          <Receipt className="h-6 w-6" /> Рахунки бюро
          <InfoTip icon="help" label="Що тут?">
            Тут рахунки, які ваше бюро виставляє клієнтам за бухгалтерське обслуговування, окремо для кожного клієнта.
            Постачальник – завжди компанія бюро. «Виставити рахунок» відкриває новий рахунок бюро з цим клієнтом як
            покупцем і з порахованими позиціями за попередній місяць: позиції з прайсу клієнта або місячна оплата,
            кількість документів, додатковий час і зустрічі (меню перемкнеться на компанію бюро). «Прайс і регулярний
            рахунок» налаштовує позиції клієнта – клієнт бачить лише рахунок; увімкнений графік виставляє його сам
            щомісяця. Рахунки, які клієнт виставляє своїм покупцям, – у його компанії: Доходи / Продаж.
          </InfoTip>
        </h1>
        <p className="text-muted-foreground">Рахунки вашого бюро для клієнтів – кожен клієнт окремо.</p>
        {specs.canSwitch && (
          <label className="flex w-fit items-center gap-2 pt-1 text-sm">
            <Switch
              checked={specs.on}
              onCheckedChange={v => specs.set(v).catch(e => toast.error((e as Error).message))}
            />
            Новий вигляд: специфікація рахунку
          </label>
        )}
      </div>

      <OfficeCompanyBar state={officeState} hint="постачальник у рахунках на цій сторінці." />

      {officeState.loading ? (
        <Loader2 className="mx-auto mt-10 h-6 w-6 animate-spin text-muted-foreground" />
      ) : officeState.list && officeState.list.length === 0 ? (
        <Card>
          <CardContent className="space-y-3 p-6">
            <p className="font-semibold">Рахунки бюро виставляє компанія бюро</p>
            <p className="text-sm text-muted-foreground">
              У вас ще немає компанії, де ви Власник. Додайте компанію свого бюро – з неї ви виставлятимете клієнтам
              рахунки за обслуговування.
            </p>
            <Button asChild size="sm">
              <Link href="/companies?add=own">
                <Building2 className="mr-1.5 h-4 w-4" /> Додати компанію бюро
              </Link>
            </Button>
          </CardContent>
        </Card>
      ) : !office ? (
        officeState.none ? (
          <p className="text-sm text-muted-foreground">
            Виберіть компанію бюро («Змінити компанію бюро»), щоб виставляти клієнтам рахунки за обслуговування.
          </p>
        ) : null
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Пошук клієнта або коду…"
                className="w-64 pl-8"
                aria-label="Пошук клієнта"
              />
            </div>
            {rows && (
              <span className="text-sm text-muted-foreground">
                Регулярні рахунки: <b className="text-foreground">{totals.recurring}</b> · До сплати від клієнтів:{' '}
                <b className="text-foreground">{zl(totals.unpaid)}</b>
                {totals.overdue > 0 && <span className="text-rose-600"> (прострочено {zl(totals.overdue)})</span>}
              </span>
            )}
            <Button variant="outline" size="sm" className="ml-auto" onClick={() => goAsOffice('/invoices?tab=sales')}>
              Усі рахунки бюро
            </Button>
          </div>

          {!rows ? (
            <Loader2 className="mx-auto mt-10 h-6 w-6 animate-spin text-muted-foreground" />
          ) : shown.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {rows.length ? 'Немає клієнтів за цим пошуком.' : 'У панелі бюро немає клієнтів.'}
            </p>
          ) : (
            <div className="space-y-2">
              {shown.map(c => {
                const expanded = open.has(c.id)
                const active = c.schedules.filter(s => s.active)
                return (
                  <Card key={c.id}>
                    <CardContent className="space-y-3 p-4">
                      <div className="flex flex-wrap items-start gap-3">
                        <button
                          type="button"
                          className="flex min-w-0 flex-1 items-start gap-2 text-left"
                          onClick={() => toggle(c.id)}
                          aria-expanded={expanded}
                        >
                          {expanded ? (
                            <ChevronDown className="mt-0.5 h-4 w-4 shrink-0" />
                          ) : (
                            <ChevronRight className="mt-0.5 h-4 w-4 shrink-0" />
                          )}
                          <span className="min-w-0">
                            <span className="block truncate font-semibold">{c.name}</span>
                            <span className="block text-xs text-muted-foreground">
                              {c.nip
                                ? `Код ${c.nip}`
                                : 'Немає коду ЄДРПОУ/РНОКПП – рахунки бюро не з’єднаються з цим клієнтом'}{' '}
                              · цього року: {c.year_count} {c.year_count === 1 ? 'рахунок' : 'рахунків'}
                              {c.year_gross ? `, ${zl(c.year_gross)}` : ''}
                            </span>
                          </span>
                        </button>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {active.length ? (
                            active.map(s => (
                              <Badge key={s.id} variant="outline" className="gap-1 border-sky-500/40 text-sky-700">
                                <Repeat className="h-3 w-3" /> {FREQ[s.frequency] ?? s.frequency}, наступний{' '}
                                {date(s.next_run)}
                                {s.auto_issue ? '' : ' (чернетка)'}
                              </Badge>
                            ))
                          ) : (
                            <Badge variant="outline" className="text-muted-foreground">
                              Без регулярного рахунку
                            </Badge>
                          )}
                          {c.unpaid > 0 && (
                            <Badge
                              className={
                                c.overdue > 0
                                  ? 'bg-rose-500/15 text-rose-700 hover:bg-rose-500/20'
                                  : 'bg-amber-500/15 text-amber-700 hover:bg-amber-500/20'
                              }
                            >
                              до сплати {zl(c.unpaid)}
                              {c.overdue > 0 ? ' · прострочено' : ''}
                            </Badge>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {specs.on && (
                            <Button size="sm" asChild>
                              <Link href={`/biuro/faktury/specyfikacja?klient=${encodeURIComponent(c.id)}`}>
                                <Calculator className="mr-1.5 h-4 w-4" /> Specyfikacja
                              </Link>
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant={specs.on ? 'outline' : 'default'}
                            onClick={() =>
                              goAsOffice(
                                `/invoices/new?firma=${encodeURIComponent(office.id)}${c.nip ? `&nabywca=${encodeURIComponent(c.nip)}` : ''}&uslugi=${encodeURIComponent(c.id)}`,
                              )
                            }
                          >
                            <PenLine className="mr-1.5 h-4 w-4" /> Виставити рахунок
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => openFee(c)}>
                            <Repeat className="mr-1.5 h-4 w-4" /> Прайс і регулярний рахунок
                          </Button>
                        </div>
                      </div>
                      {expanded && (
                        <div className="rounded-md border">
                          {c.invoices.length === 0 ? (
                            <p className="p-3 text-sm text-muted-foreground">
                              Бюро ще не виставляло рахунків цій компанії.
                            </p>
                          ) : (
                            <table className="w-full text-sm">
                              <thead className="text-left text-xs text-muted-foreground">
                                <tr className="border-b">
                                  <th className="p-2 font-medium">Номер</th>
                                  <th className="p-2 font-medium">Виставлено</th>
                                  <th className="p-2 font-medium">Термін</th>
                                  <th className="p-2 text-right font-medium">Разом</th>
                                  <th className="p-2 text-right font-medium">До сплати</th>
                                </tr>
                              </thead>
                              <tbody>
                                {c.invoices.map(i => (
                                  <tr
                                    key={i.id}
                                    className="cursor-pointer border-b last:border-0 hover:bg-muted/50"
                                    onClick={() => goAsOffice(`/invoices/${i.id}`)}
                                  >
                                    <td className="p-2 font-medium">
                                      {i.status === 'draft' ? (
                                        <Badge variant="outline">Чернетка</Badge>
                                      ) : (
                                        i.number || '—'
                                      )}
                                    </td>
                                    <td className="p-2">{date(i.issue_date)}</td>
                                    <td className="p-2">{date(i.due_date)}</td>
                                    <td className="p-2 text-right tabular-nums">{zl(i.gross, i.currency)}</td>
                                    <td
                                      className={`p-2 text-right tabular-nums ${i.left > 0 && i.due_date && i.due_date < todayInCountry() ? 'font-medium text-rose-600' : ''}`}
                                    >
                                      {i.left > 0 ? zl(i.left, i.currency) : '—'}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          )}
                        </div>
                      )}
                    </CardContent>
                  </Card>
                )
              })}
            </div>
          )}
        </>
      )}

      {feeFor && (
        <ServiceFeeDialog
          client={{ id: feeFor.id, name: feeFor.name, nip: feeFor.nip }}
          open={!!feeFor}
          onOpenChange={o => {
            if (!o) {
              setFeeFor(null)
              load()
            }
          }}
        />
      )}
    </div>
  )
}

export default function OfficeInvoicingPage() {
  return (
    <Suspense fallback={null}>
      <OfficeInvoicing />
    </Suspense>
  )
}
