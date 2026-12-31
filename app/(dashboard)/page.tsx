'use client'

import { APP_LOCALE } from '@/lib/country'
import { Suspense, useCallback, useEffect, useState } from 'react'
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
import { Board } from '@/components/pulpit/board'
import { OfficeLimitsCard } from '@/components/office/limits-card'
import { OfficeCzuwanie } from '@/components/czuwanie/office-czuwanie'
import { PanelBombaCard } from '@/components/przeniesienie/panel-bomba-card'
import { HrClientsCard } from '@/components/office/hr-clients-card'
import { OfficeFeeCard } from '@/components/office/office-fee-card'
import { LIMITS_CARD_ENABLED } from '@/lib/office/limits-flag'
import { MojDzienView } from '@/components/moj-dzien/moj-dzien-view'
import { OfficeToday } from '@/components/today-v2/office-today'
import { OnboardingSuggestion } from '@/components/onboarding/onboarding-gate'
import { useFeature } from '@/lib/feature-flags/client'
import { TODAY_V2 } from '@/components/nav/panel-v2'

/** null = nie udało się wczytać źródła albo brak uprawnienia w tej firmie; 0 = sprawdzone zero */
type Count = number | null
interface CompanyRow {
  id: string
  name: string
  nip: string | null
  tax_form: string
  ksef_new: Count
  ksef_to_clarify: Count
  open_changes: Count
  new_documents: Count
  month_documents: Count
  hr_open: Count
  month_closed: boolean | null
  due_amount: Count
  overdue_amount: Count
}
interface Overview {
  month: string
  docs_month: string
  companies: CompanyRow[]
  totals: {
    companies: number
    ksef_new: Count
    ksef_to_clarify: Count
    open_changes: Count
    new_documents: Count
    month_documents: Count
    hr_open: Count
    to_close: Count
    to_close_of: number
    due_amount: Count
    overdue_amount: Count
    zus_arrears_companies: Count
    zus_arrears_amount: Count
    zus_registrations_pending: Count
  }
}

const FAILED = 'Nie udało się wczytać, kliknij „Odśwież”'
const pln = (v: number) => `${v.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} грн`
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
  /** null = nie udało się wczytać (kafelek mówi to wprost, zamiast pokazać 0) */
  value: string | number | null
  hint?: string
  icon: LucideIcon
  tone: string
  href: string
}) {
  const note = value === null ? FAILED : hint
  return (
    <Link href={href}>
      <Card className="stat-card group h-full cursor-pointer gap-0 py-0 transition-all hover:shadow-md">
        <CardContent className="px-4 py-3">
          <div className="flex items-start gap-3">
            <div className={`shrink-0 rounded-lg p-2 transition-transform group-hover:scale-105 ${tone}`}>
              <Icon className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="stat-title truncate text-sm font-medium leading-tight text-muted-foreground" title={title}>
                {title}
              </p>
              <p
                className={`stat-value mt-0.5 font-bold leading-tight text-foreground ${
                  typeof value === 'string' && value.length > 14 ? 'text-lg' : 'text-2xl'
                }`}
              >
                {value ?? '—'}
              </p>
              {note && (
                <p
                  className={`mt-0.5 line-clamp-2 text-xs leading-snug ${value === null ? 'text-amber-800 dark:text-amber-200' : 'text-muted-foreground'}`}
                  title={note}
                >
                  {note}
                </p>
              )}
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
  const workspaceV2 = useFeature('workspace_v2').on
  const [data, setData] = useState<Overview | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Widok klienta: od razu na pulpit klienta (bez pośredniej strony z przyciskiem)
  useEffect(() => {
    // /#cennik: layout przenosi na /cennik, nie przebijamy tego przejściem do panelu klienta
    if (window.location.hash === '#cennik') return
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
  const body = (
    <>
      {error && (
        <Card className="border-destructive/40">
          <CardContent className="flex items-center gap-2 p-4 text-sm text-destructive">
            <AlertCircle className="h-4 w-4" /> {error}
          </CardContent>
        </Card>
      )}

      {loading && !data && (
        <div className="flex h-48 items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      )}

      {/* Karty-widżety: kolejność domyślna i nazwy w lib/pulpit/core.ts */}
      <Board
        board="biuro"
        widgets={{
          kadry: <HrClientsCard />,
          kafelki: t && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Tile
                title="Рахунки постачальників на перевірку"
                value={t.ksef_new}
                hint={t.ksef_to_clarify ? `${t.ksef_to_clarify} do wyjaśnienia` : undefined}
                icon={FileDown}
                tone="bg-blue-500/10 text-blue-600"
                href="/companies/do-zrobienia?lista=ksef"
              />
              <Tile
                title="Zmiany po zamknięciu miesiąca"
                value={t.open_changes}
                hint="Нові або змінені документи, що впливають на ПДВ і податок"
                icon={BellRing}
                tone="bg-orange-500/10 text-orange-700 dark:text-orange-400"
                href="/companies/do-zrobienia?lista=zmiany"
              />
              <Tile
                title={`Do zamknięcia za ${monthLabel(data.month)}`}
                value={t.to_close}
                hint={`z ${t.to_close_of} firm`}
                icon={LockOpen}
                tone="bg-amber-500/10 text-amber-700 dark:text-amber-400"
                href="/companies/do-zrobienia?lista=zamkniecie"
              />
              <Tile
                title="Podatki i ZUS: po terminie i płatne w 5 dni roboczych"
                value={t.due_amount === null ? null : pln(t.due_amount)}
                hint={t.overdue_amount ? `po terminie: ${pln(t.overdue_amount)}` : undefined}
                icon={CreditCard}
                tone="bg-rose-500/10 text-rose-600"
                href="/companies/do-zrobienia?lista=podatki"
              />
              <Tile
                title="Dokumenty do przejrzenia"
                value={t.new_documents}
                hint={[
                  'od wszystkich klientów (WWW, WhatsApp, e-mail)',
                  t.hr_open ? `pisma kadrowe do obsługi: ${t.hr_open} (np. zajęcia komornicze)` : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
                icon={FolderOpen}
                tone="bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                href="/all-documents?scope=mine"
              />
              <Tile
                title={`Licznik dokumentów – ${monthLabel(data.docs_month)}`}
                value={t.month_documents}
                hint="Рахунки продажу й купівлі, інші документи та касові звіти в усіх клієнтів"
                icon={Hash}
                tone="bg-teal-500/10 text-teal-700 dark:text-teal-400"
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
                tone="bg-sky-500/10 text-sky-700 dark:text-sky-400"
                href="/biuro/faktury"
              />
            </div>
          ),
          'na-dzis': t && TODAY_V2 && !workspaceV2 && <MojDzienView embedded />,
          propozycje: t && <OfficeCzuwanie onOpen={openCompany} />,
          klienci: t && (
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Przegląd klientów</CardTitle>
                <CardDescription>
                  Stan rozliczenia za {monthLabel(data.month)}. Kliknij firmę, aby przejść do jej rozliczenia. Kreska
                  oznacza brak dostępu albo danych, których nie udało się wczytać.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {data.companies.length === 0 ? (
                  <p className="py-8 text-center text-sm text-muted-foreground">Nie masz jeszcze przypisanych firm.</p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow className="[&>th]:whitespace-normal [&>th]:px-2 [&>th]:leading-tight">
                        <TableHead>Компанія</TableHead>
                        <TableHead className="text-center" title="Нові вхідні рахунки на перевірку">
                          Нові
                        </TableHead>
                        <TableHead className="text-center" title="Документи від клієнта на перевірку">
                          На перевірку
                        </TableHead>
                        <TableHead className="text-center" title="Документи цього місяця (лічильник документів)">
                          Цього місяця
                        </TableHead>
                        <TableHead>Місяць</TableHead>
                        <TableHead className="text-center" title="Зміни після закриття місяця">
                          Зміни
                        </TableHead>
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
                            <div className="text-xs text-muted-foreground">
                              {[c.nip ? `Код ${c.nip}` : '', c.tax_form].filter(Boolean).join(' · ')}
                            </div>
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
                              <span className="text-muted-foreground">{c.ksef_new ?? '—'}</span>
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
                              <span className="text-muted-foreground">{c.new_documents ?? '—'}</span>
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
                              <span className="text-muted-foreground">{c.month_documents ?? '—'}</span>
                            )}
                          </TableCell>
                          <TableCell>
                            {c.month_closed === null ? (
                              <span className="text-muted-foreground">—</span>
                            ) : c.month_closed ? (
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
                              <Badge className="bg-orange-500/15 text-orange-700 hover:bg-orange-500/20">
                                {c.open_changes}
                              </Badge>
                            ) : (
                              <span className="text-muted-foreground">{c.open_changes ?? '—'}</span>
                            )}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {c.due_amount ? (
                              <span className={c.overdue_amount ? 'font-medium text-rose-600' : ''}>
                                {pln(c.due_amount)}
                              </span>
                            ) : (
                              <span className="text-muted-foreground">{c.due_amount === null ? '—' : pln(0)}</span>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          ),
          limity: t && LIMITS_CARD_ENABLED && <OfficeLimitsCard />,
          oplata: t && <OfficeFeeCard />,
          'panel-bomba': t && <PanelBombaCard />,
        }}
      />
    </>
  )
  // Nowy układ: kolejka spraw na górze, dotychczasowe kafelki i przegląd klientów niżej
  if (workspaceV2)
    return (
      <div className="space-y-6">
        <Suspense fallback={null}>
          <OfficeToday
            ksefNew={error ? null : t?.ksef_new}
            newDocuments={error ? null : t?.new_documents}
            onRefresh={load}
          />
        </Suspense>
        <OnboardingSuggestion place="today" />
        {body}
      </div>
    )
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          {/* „Dziś” (od 17.12.2026): Panel księgowej i Mój dzień na jednym ekranie startowym */}
          <h1 className="text-2xl font-bold tracking-tight text-foreground">{TODAY_V2 ? 'Dziś' : 'Panel księgowej'}</h1>
          <p className="text-lg text-muted-foreground">Co wymaga mojej uwagi?</p>
        </div>
        <Button variant="outline" size="sm" onClick={load} disabled={loading}>
          <RefreshCw className={`mr-2 h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Odśwież
        </Button>
      </div>

      {body}
    </div>
  )
}
