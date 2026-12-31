'use client'

import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileDown,
  FolderOpen,
  Loader2,
  Plus,
  RefreshCw,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { useApp } from '@/lib/context'
import { APP_LOCALE } from '@/lib/country'
import { KIND_LABEL, dueLabel, type DayTask, type DayTaskKind } from '@/lib/moj-dzien/core'
import {
  DUE_LABEL,
  NO_OWNER,
  STATE_LABEL,
  filterQuery,
  filterQueue,
  isUrgent,
  ownerOf,
  pageOf,
  parseFilter,
  taskState,
  type Owner,
  type QueueFilter,
} from '@/lib/moj-dzien/queue'
import { useOfficeCompany } from '@/lib/office/use-office-company'
import { cn } from '@/lib/utils'

interface DayData {
  today: string
  me: string
  tasks: DayTask[]
  failed?: string[]
  owners?: Record<string, Owner>
  staff: { id: string; name: string }[]
  companies: { id: string; name: string }[]
}
/** null = nie udało się sprawdzić, undefined = jeszcze się wczytuje */
type Count = number | null | undefined

const pln = (v: number) => v.toLocaleString(APP_LOCALE, { style: 'currency', currency: 'UAH' })

const ACTION: Record<DayTaskKind, string> = {
  deadline: 'Wyślij kwoty',
  unpaid: 'Sprawdź zapłatę',
  ksef: 'Przejrzyj faktury',
  missing: 'Otwórz braki',
  czuwanie: 'Zapytaj klienta',
  changes: 'Zobacz zmiany',
  review: 'Sprawdź dokument',
  manual: 'Otwórz',
}

function Shortcut({
  label,
  value,
  href,
  onClick,
  active,
  icon: Icon,
  tone,
}: {
  label: string
  value: Count
  href?: string
  onClick?: () => void
  active?: boolean
  icon: typeof FileDown
  tone: string
}) {
  const cls = cn(
    'flex min-h-14 min-w-0 flex-1 items-center gap-2.5 rounded-2xl border bg-card px-3 py-2 text-left transition-colors hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-4',
    active && 'border-primary bg-primary/5',
  )
  const body = (
    <>
      <Icon className={cn('h-5 w-5 shrink-0 max-[420px]:hidden', tone)} aria-hidden />
      <span className="min-w-0">
        <span className={cn('block font-bold leading-tight tabular-nums', value === null ? 'text-sm' : 'text-xl')}>
          {value === undefined ? '…' : value === null ? 'nie sprawdzono' : value}
        </span>
        <span className="block text-[13px] leading-tight text-muted-foreground">{label}</span>
      </span>
    </>
  )
  return href ? (
    <Link href={href} className={cls}>
      {body}
    </Link>
  ) : (
    <button type="button" onClick={onClick} aria-pressed={active} className={cls}>
      {body}
    </button>
  )
}

function Filter({
  label,
  value,
  onChange,
  options,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  options: [string, string][]
}) {
  return (
    <label className="min-w-0 max-sm:w-[calc(50%-0.25rem)]">
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={e => onChange(e.target.value)}
        className={cn(
          'h-10 w-full rounded-lg border bg-background px-2.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:max-w-[13rem]',
          value && 'border-primary font-medium',
        )}
      >
        <option value="">{label}: wszystko</option>
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    </label>
  )
}

/**
 * Nowy układ, ekran „Dziś” biura: sprawy wszystkich klientów w jednej kolejce. Firma wybrana u góry jej nie zawęża.
 * Filtry i strona są w adresie, więc powrót z karty klienta trafia w to samo miejsce.
 */
export function OfficeToday({
  ksefNew,
  newDocuments,
  onRefresh,
}: {
  ksefNew: Count
  newDocuments: Count
  onRefresh: () => void
}) {
  const router = useRouter()
  const params = useSearchParams()
  const { userCompanies, activeCompany, setActiveCompany } = useApp()
  const { office } = useOfficeCompany()
  const [data, setData] = useState<DayData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [checkedAt, setCheckedAt] = useState<Date | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const latest = useRef(0)
  const listRef = useRef<HTMLElement>(null)

  const load = useCallback(async () => {
    const seq = ++latest.current
    setLoading(true)
    try {
      const r = await fetch('/api/office/moj-dzien', { cache: 'no-store' })
      const d = await r.json().catch(() => ({}))
      if (!r.ok || !Array.isArray(d.tasks)) throw new Error(d.error || 'Nie udało się wczytać spraw')
      if (seq !== latest.current) return
      setData(d)
      setError(null)
      setCheckedAt(new Date())
    } catch (e) {
      // Stara lista zostaje na ekranie, ale komunikat mówi, że nie jest aktualna
      if (seq === latest.current) setError((e as Error).message)
    } finally {
      if (seq === latest.current) setLoading(false)
    }
  }, [])
  useEffect(() => {
    void load()
    return () => {
      latest.current++
    }
  }, [load])

  const filter = useMemo(() => parseFilter(new URLSearchParams(params?.toString() ?? '')), [params])
  const setFilter = (change: Partial<QueueFilter>) => {
    const q = filterQuery({ ...filter, strona: 1, ...change })
    router.replace(q ? `/?${q}` : '/', { scroll: false })
  }

  const today = data?.today ?? ''
  const owners = useMemo(() => data?.owners ?? {}, [data])
  const tasks = useMemo(() => data?.tasks ?? [], [data])
  const rows = useMemo(() => filterQueue(tasks, filter, { today, owners }), [tasks, filter, today, owners])
  const page = pageOf(rows, filter.strona)
  const urgent = tasks.filter(t => isUrgent(t, today)).length
  const people = useMemo(() => {
    const m = new Map<string, string>()
    for (const t of tasks) {
      const o = ownerOf(t, owners)
      if (o) m.set(o.id, o.name)
    }
    if (data && !m.has(data.me) && data.staff.some(s => s.id === data.me)) m.set(data.me, '')
    return [...m]
      .map(([id, name]): [string, string] => [id, id === data?.me ? 'Moje' : name])
      .sort((a, b) => Number(b[1] === 'Moje') - Number(a[1] === 'Moje') || a[1].localeCompare(b[1], 'pl'))
  }, [tasks, owners, data])
  const companies = useMemo(
    () =>
      (data?.companies ?? [])
        .filter(c => tasks.some(t => t.company_id === c.id))
        .map((c): [string, string] => [c.id, c.name])
        .sort((a, b) => a[1].localeCompare(b[1], 'pl')),
    [data, tasks],
  )
  const kinds = [...new Set(tasks.map(t => t.kind))].map((k): [string, string] => [k, KIND_LABEL[k]])
  const filtered = !!(filter.firma || filter.osoba || filter.termin || filter.stan || filter.typ)
  const failed = data?.failed ?? []

  const open = (t: DayTask) => {
    const c = t.company_id ? userCompanies.find(x => x.id === t.company_id) : undefined
    if (c && c.id !== activeCompany?.id) {
      setActiveCompany(c)
      toast.info(`Wybrany klient: ${c.name}`)
    }
    if (t.href) router.push(t.href)
  }
  const done = async (t: DayTask) => {
    setBusy(t.key)
    try {
      const r = await fetch('/api/office/moj-dzien', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'done', id: t.task_id }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || 'Nie udało się zapisać')
      toast.success('Zrobione')
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }
  const goTo = (strona: number) => {
    setFilter({ strona })
    listRef.current?.scrollIntoView({ block: 'start' })
  }

  return (
    <div className="space-y-4" data-today="office">
      <header className="flex flex-wrap items-end justify-between gap-3 xl:pr-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight">Dziś</h1>
          <p className="text-sm font-medium">
            Wszyscy klienci{data ? ` (${data.companies.length})` : ''}
            {activeCompany && (
              <span className="font-normal text-muted-foreground">, nie tylko {activeCompany.name} wybrana u góry</span>
            )}
          </p>
          <p className="text-[13px] text-muted-foreground" aria-live="polite">
            {!checkedAt
              ? error
                ? 'nie udało się sprawdzić'
                : 'sprawdzamy dane…'
              : `sprawdzono o ${checkedAt.toLocaleTimeString(APP_LOCALE, { hour: '2-digit', minute: '2-digit' })}, ${failed.length ? `źródła z błędem: ${failed.length}` : 'wszystkie źródła'}`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button asChild variant="outline" className="h-10">
            <Link href="/moj-dzien">
              <Plus className="mr-1 h-4 w-4" /> Zadanie lub zastępstwo
            </Link>
          </Button>
          <Button
            variant="outline"
            size="icon"
            className="h-10 w-10"
            title="Odśwież"
            disabled={loading}
            onClick={() => {
              void load()
              onRefresh()
            }}
          >
            <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin motion-reduce:animate-none')} />
            <span className="sr-only">Odśwież</span>
          </Button>
        </div>
      </header>

      <div className="flex gap-2 sm:gap-3">
        <Shortcut
          label="Pilne"
          value={data ? urgent : error ? null : undefined}
          active={filter.termin === 'pilne'}
          onClick={() => setFilter({ termin: filter.termin === 'pilne' ? '' : 'pilne' })}
          icon={AlertTriangle}
          tone="text-red-700 dark:text-red-300"
        />
        <Shortcut
          label="Faktury z KSeF"
          value={ksefNew}
          href="/companies/do-zrobienia?lista=ksef"
          icon={FileDown}
          tone="text-primary"
        />
        <Shortcut
          label="Dokumenty"
          value={newDocuments}
          href="/all-documents?scope=mine"
          icon={FolderOpen}
          tone="text-primary"
        />
      </div>

      {(error || failed.length > 0) && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/30 dark:text-amber-200"
        >
          <span>
            {error ? (
              `${error}.${data ? ' Lista poniżej jest z poprzedniego sprawdzenia.' : ''}`
            ) : (
              <>
                Nie udało się potwierdzić: <span>{failed.join(', ')}</span>. Lista może być niepełna.
              </>
            )}
          </span>
          <Button size="sm" variant="outline" onClick={load} disabled={loading}>
            Spróbuj ponownie
          </Button>
        </div>
      )}

      <section
        ref={listRef}
        aria-labelledby="kolejka"
        data-tour="today-queue"
        className="scroll-mt-20 rounded-2xl border bg-card shadow-sm"
        data-queue-total={data ? rows.length : undefined}
      >
        <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
          <h2 id="kolejka" className="mr-2 font-semibold max-sm:w-full">
            Kolejka spraw{data ? ` (${filtered ? `${rows.length} z ${tasks.length}` : tasks.length})` : ''}
          </h2>
          <Filter label="Firma" value={filter.firma} onChange={firma => setFilter({ firma })} options={companies} />
          <Filter
            label="Osoba"
            value={filter.osoba}
            onChange={osoba => setFilter({ osoba })}
            options={[...people, [NO_OWNER, 'Bez opiekuna']]}
          />
          <Filter
            label="Termin"
            value={filter.termin}
            onChange={v => setFilter({ termin: v as QueueFilter['termin'] })}
            options={Object.entries(DUE_LABEL)}
          />
          <Filter
            label="Stan"
            value={filter.stan}
            onChange={v => setFilter({ stan: v as QueueFilter['stan'] })}
            options={Object.entries(STATE_LABEL)}
          />
          <Filter
            label="Rodzaj"
            value={filter.typ}
            onChange={v => setFilter({ typ: v as QueueFilter['typ'] })}
            options={kinds}
          />
          {filtered && (
            <Button
              variant="ghost"
              size="sm"
              className="h-10"
              onClick={() => setFilter({ firma: '', osoba: '', termin: '', stan: '', typ: '' })}
            >
              Wyczyść
            </Button>
          )}
        </div>

        {!data ? (
          <p className="flex items-center gap-2 p-4 text-sm text-muted-foreground">
            {error ? (
              'Nie udało się potwierdzić, czy są sprawy do zrobienia.'
            ) : (
              <>
                <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden /> Wczytujemy sprawy
                wszystkich klientów…
              </>
            )}
          </p>
        ) : rows.length === 0 ? (
          <p className="flex items-center gap-2 p-4 text-sm">
            {filtered && tasks.length > 0 ? (
              'Żadna sprawa nie pasuje do filtrów.'
            ) : failed.length > 0 || error ? (
              'Nie udało się potwierdzić, czy są sprawy do zrobienia.'
            ) : (
              <>
                <CheckCircle2 className="h-4 w-4 text-emerald-700 dark:text-emerald-300" aria-hidden /> Nic nie czeka.
                Sprawdziliśmy wszystkie źródła.
              </>
            )}
          </p>
        ) : (
          <ul className="divide-y">
            {page.items.map(t => {
              const late = isUrgent(t, today)
              const owner = ownerOf(t, owners)
              return (
                <li key={t.key} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 lg:flex-nowrap">
                  {t.kind === 'manual' && t.task_id && (
                    <Checkbox aria-label="Zrobione" disabled={busy === t.key} onCheckedChange={() => done(t)} />
                  )}
                  <div className="min-w-0 flex-1 basis-64">
                    <p className="line-clamp-2 font-semibold leading-snug" title={t.company_name ?? undefined}>
                      {t.company_id && t.company_name ? (
                        <Link href={`/companies/${t.company_id}`} className="hover:underline">
                          {t.company_name}
                        </Link>
                      ) : (
                        'Sprawa biura'
                      )}
                      {t.company_id && t.company_id === office?.id && (
                        <Badge variant="outline" className="ml-2 align-middle">
                          Twoje biuro
                        </Badge>
                      )}
                    </p>
                    <p className="text-sm leading-snug">{t.title}</p>
                    <p className="text-[13px] text-muted-foreground">
                      {[
                        KIND_LABEL[t.kind],
                        STATE_LABEL[taskState(t)],
                        owner ? `opiekun: ${owner.id === data.me ? 'Ty' : owner.name}` : 'bez opiekuna',
                        t.detail,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                  {!!t.amount && <span className="whitespace-nowrap font-semibold tabular-nums">{pln(t.amount)}</span>}
                  <span
                    className={cn(
                      'min-w-20 whitespace-nowrap text-sm lg:text-right',
                      late ? 'font-semibold text-red-700 dark:text-red-300' : 'text-muted-foreground',
                    )}
                  >
                    {t.due ? dueLabel(t.due, today) : 'bez terminu'}
                  </span>
                  {t.href && (
                    <Button
                      size="sm"
                      variant={late ? 'default' : 'outline'}
                      className="min-h-10 max-lg:ml-auto lg:w-44"
                      onClick={() => open(t)}
                    >
                      {ACTION[t.kind]} <ArrowRight className="ml-1 h-4 w-4" />
                    </Button>
                  )}
                </li>
              )
            })}
          </ul>
        )}

        {page.pages > 1 && (
          <nav
            aria-label="Strony kolejki"
            className="flex items-center justify-between gap-2 border-t px-4 py-2 text-sm"
          >
            <span className="tabular-nums text-muted-foreground">
              {page.from}–{page.to} z {page.total}
            </span>
            <span className="flex gap-2">
              <Button variant="outline" className="h-10" disabled={page.page === 1} onClick={() => goTo(page.page - 1)}>
                <ChevronLeft className="h-4 w-4" /> Poprzednie
              </Button>
              <Button
                variant="outline"
                className="h-10"
                disabled={page.page === page.pages}
                onClick={() => goTo(page.page + 1)}
              >
                Następne <ChevronRight className="h-4 w-4" />
              </Button>
            </span>
          </nav>
        )}
      </section>
    </div>
  )
}
