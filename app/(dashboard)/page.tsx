'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  AlertCircle,
  BellRing,
  Building2,
  Hash,
  Receipt,
  CreditCard,
  FileDown,
  FolderOpen,
  Loader2,
  Lock,
  LockOpen,
  RefreshCw,
  Shield,
  type LucideIcon,
} from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useApp } from '@/lib/context'
import { OfficeLimitsCard } from '@/components/office/limits-card'
import { LIMITS_CARD_ENABLED } from '@/lib/office/limits-flag'

interface CompanyRow {
  id: string
  name: string
  nip: string | null
  tax_form: string
  ksef_new: number
  ksef_to_clarify: number
  open_changes: number
  new_documents: number
  month_documents?: number
  hr_open?: number
  month_closed: boolean
  due_amount: number
  overdue_amount: number
}
interface Overview {
  month: string
  docs_month?: string
  companies: CompanyRow[]
  totals: {
    companies: number
    ksef_new: number
    ksef_to_clarify: number
    open_changes: number
    new_documents: number
    month_documents?: number
    hr_open?: number
    to_close: number
    due_amount: number
    overdue_amount: number
    zus_arrears_companies?: number
    zus_arrears_amount?: number
    zus_registrations_pending?: number
  }
}

const pln = (v: number) => `${v.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} zł`
const monthLabel = (m: string) => `${m.slice(5, 7)}.${m.slice(0, 4)}`

function Tile({
  title,
  value,
  hint,
  icon: Icon,
  tone,
  href,
}: {
  title: string
  value: string | number
  hint?: string
  icon: LucideIcon
  tone: string
  href: string
}) {
  return (
    <Link href={href}>
      <Card className="stat-card group h-full cursor-pointer transition-all hover:shadow-md">
        <CardContent className="p-5">
          <div className="flex items-start gap-4">
            <div className={`rounded-xl p-3 transition-transform group-hover:scale-105 ${tone}`}>
              <Icon className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="stat-title text-sm font-medium leading-tight text-muted-foreground">{title}</p>
              <p className="stat-value mt-1 text-3xl font-bold text-foreground">{value}</p>
              {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
            </div>
          </div>
        </CardContent>
      </Card>
    </Link>
  )
}

export default function AccountantDashboard() {
  const { viewMode, userCompanies, setActiveCompany } = useApp()
  const router = useRouter()
  const [data, setData] = useState<Overview | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Widok klienta: od razu na pulpit klienta (bez pośredniej strony z przyciskiem)
  useEffect(() => {
    if (viewMode === 'client') router.replace('/client')
  }, [viewMode, router])

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch('/api/accountant/overview', { cache: 'no-store' })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Nie udało się wczytać panelu')
      setData(json)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => {
    if (viewMode !== 'client') load()
  }, [viewMode, load])

  const openCompany = (id: string, href: string) => {
    const c = userCompanies.find(x => x.id === id)
    if (c) setActiveCompany(c)
    router.push(href)
  }

  if (viewMode === 'client') {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4">
        <h1 className="text-2xl font-semibold">Panel klienta</h1>
        <Button asChild>
          <Link href="/client">Otwórz panel klienta</Link>
        </Button>
      </div>
    )
  }

  const t = data?.totals
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Panel księgowej</h1>
          <p className="text-lg text-muted-foreground">Co wymaga mojej uwagi?</p>
        </div>
        <Button variant="outline" size="sm" onClick={load} disabled={loading}>
          <RefreshCw className={`mr-2 h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Odśwież
        </Button>
      </div>

      {error && (
        <Card className="border-destructive/40">
          <CardContent className="flex items-center gap-2 p-4 text-sm text-destructive">
            <AlertCircle className="h-4 w-4" /> {error}
          </CardContent>
        </Card>
      )}

      {loading && !data ? (
        <div className="flex h-48 items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : t ? (
        <>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            <Tile
              title="Faktury z KSeF do przejrzenia"
              value={t.ksef_new}
              hint={t.ksef_to_clarify ? `${t.ksef_to_clarify} do wyjaśnienia` : undefined}
              icon={FileDown}
              tone="bg-blue-500/10 text-blue-600"
              href="/ksef"
            />
            <Tile
              title="Zmiany po zamknięciu miesiąca"
              value={t.open_changes}
              hint="Nowe lub zmienione dokumenty wpływające na VAT i podatek"
              icon={BellRing}
              tone="bg-orange-500/10 text-orange-600"
              href="/rozliczenie"
            />
            <Tile
              title={`Do zamknięcia za ${monthLabel(data.month)}`}
              value={t.to_close}
              hint={`z ${t.companies} firm`}
              icon={LockOpen}
              tone="bg-amber-500/10 text-amber-600"
              href={`/rozliczenie?month=${data.month}`}
            />
            <Tile
              title="Podatki i ZUS do zapłaty (7 dni)"
              value={pln(t.due_amount)}
              hint={t.overdue_amount ? `po terminie: ${pln(t.overdue_amount)}` : undefined}
              icon={CreditCard}
              tone="bg-rose-500/10 text-rose-600"
              href="/tax-obligations"
            />
            <Tile
              title="Zaległości w ZUS"
              value={t.zus_arrears_companies ? `${t.zus_arrears_companies} ${t.zus_arrears_companies === 1 ? 'klient' : 'klientów'}` : 'brak'}
              hint={[
                t.zus_arrears_amount ? `razem ${pln(t.zus_arrears_amount)} wg ostatnich odczytów z eZUS` : 'Deklaracje, zapłata, saldo i PEL w ZUS klientów',
                t.zus_registrations_pending ? `zgłoszenia ZUA / ZWUA do wysłania: ${t.zus_registrations_pending}` : '',
              ]
                .filter(Boolean)
                .join(' · ')}
              icon={Shield}
              tone="bg-red-500/10 text-red-600"
              href="/companies/zus"
            />
            <Tile
              title="Документи на перевірку"
              value={t.new_documents}
              hint={t.hr_open ? `pisma kadrowe do obsługi: ${t.hr_open} (np. zajęcia komornicze)` : 'Від усіх клієнтів (веб, WhatsApp, e-mail)'}
              icon={FolderOpen}
              tone="bg-emerald-500/10 text-emerald-600"
              href="/all-documents?scope=mine"
            />
            <Tile
              title="Лічильник документів за цей місяць"
              value={t.month_documents ?? 0}
              hint="Рахунки продажу й купівлі, інші документи та касові звіти в усіх клієнтів"
              icon={Hash}
              tone="bg-teal-500/10 text-teal-600"
              href="/companies/czas-pracy?tab=counters"
            />
            <Tile
              title="Klienci"
              value={t.companies}
              icon={Building2}
              tone="bg-violet-500/10 text-violet-600"
              href="/companies"
            />
            <Tile
              title="Рахунки бюро"
              value="Рахунки для клієнтів"
              hint="Рахунки вашого бюро за обслуговування клієнтів і регулярні рахунки – окремо для кожного клієнта"
              icon={Receipt}
              tone="bg-sky-500/10 text-sky-600"
              href="/biuro/faktury"
            />
          </div>

          {LIMITS_CARD_ENABLED && <OfficeLimitsCard />}

          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Przegląd klientów</CardTitle>
              <CardDescription>Stan rozliczenia za {monthLabel(data.month)}. Kliknij firmę, aby przejść do jej rozliczenia.</CardDescription>
            </CardHeader>
            <CardContent>
              {data.companies.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">Nie masz jeszcze przypisanych firm.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow className="[&>th]:whitespace-normal [&>th]:px-2 [&>th]:leading-tight">
                      <TableHead>Компанія</TableHead>
                      <TableHead className="text-center" title="Нові вхідні рахунки на перевірку">Нові</TableHead>
                      <TableHead className="text-center" title="Документи від клієнта на перевірку">На перевірку</TableHead>
                      <TableHead className="text-center" title="Документи цього місяця (лічильник документів)">Цього місяця</TableHead>
                      <TableHead>Місяць</TableHead>
                      <TableHead className="text-center" title="Зміни після закриття місяця">Зміни</TableHead>
                      <TableHead className="text-right">До сплати</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody className="[&_td]:px-2">
                    {data.companies.map(c => (
                      <TableRow
                        key={c.id}
                        className="cursor-pointer"
                        onClick={() => openCompany(c.id, `/rozliczenie?month=${data.month}&company=${c.id}`)}
                      >
                        <TableCell className="min-w-[11rem] max-w-[18rem] whitespace-normal px-2">
                          <div className="font-medium leading-tight">{c.name}</div>
                          <div className="text-xs text-muted-foreground">{[c.nip ? `Код ${c.nip}` : '', c.tax_form].filter(Boolean).join(' · ')}</div>
                          {!!c.hr_open && (
                            <button
                              className="mt-1 rounded-md transition-opacity hover:opacity-75"
                              onClick={e => {
                                e.stopPropagation()
                                openCompany(c.id, '/hr/documents')
                              }}
                            >
                              <Badge variant="outline" className="border-amber-500/40 text-amber-700">
                                {c.hr_open} {c.hr_open === 1 ? 'pismo kadrowe' : 'pisma kadrowe'} do obsługi
                              </Badge>
                            </button>
                          )}
                        </TableCell>
                        <TableCell className="text-center">
                          {c.ksef_new ? (
                            <button
                              type="button"
                              className="rounded-full bg-blue-500/10 px-2 py-0.5 text-xs font-medium text-blue-700 hover:bg-blue-500/20"
                              onClick={e => {
                                e.stopPropagation()
                                openCompany(c.id, '/ksef')
                              }}
                            >
                              {c.ksef_new}
                            </button>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-center">
                          {c.new_documents ? (
                            <button
                              type="button"
                              className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-700 hover:bg-emerald-500/20"
                              title="Відкрити документи цієї компанії на перевірку"
                              onClick={e => {
                                e.stopPropagation()
                                openCompany(c.id, '/all-documents')
                              }}
                            >
                              {c.new_documents}
                            </button>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-center tabular-nums">
                          {c.month_documents ? (
                            <button
                              type="button"
                              className="rounded-full px-2 py-0.5 text-xs font-medium hover:bg-muted"
                              title="Лічильники документів (Робочий час і рентабельність)"
                              onClick={e => {
                                e.stopPropagation()
                                router.push('/companies/czas-pracy?tab=counters')
                              }}
                            >
                              {c.month_documents}
                            </button>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell>
                          {c.month_closed ? (
                            <Badge variant="outline" className="gap-1 border-emerald-500/40 text-emerald-700">
                              <Lock className="h-3 w-3" /> Zamknięty
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="gap-1 border-amber-500/40 text-amber-700">
                              <LockOpen className="h-3 w-3" /> Otwarty
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-center">
                          {c.open_changes ? (
                            <Badge className="bg-orange-500/15 text-orange-700 hover:bg-orange-500/20">{c.open_changes}</Badge>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {c.due_amount ? (
                            <span className={c.overdue_amount ? 'font-medium text-rose-600' : ''}>{pln(c.due_amount)}</span>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </>
      ) : null}
    </div>
  )
}
