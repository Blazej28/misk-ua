'use client'

import { Suspense, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import {
  AlertTriangle,
  BookOpen,
  CalendarRange,
  CheckCircle2,
  CircleHelp,
  Compass,
  FileText,
  Newspaper,
  Plus,
  Printer,
  Search,
  ShieldAlert,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react'
import { useApp } from '@/lib/context'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  COUNTRIES,
  COUNTRY_GROUP_LABELS,
  LEGAL_STATE,
  LEGAL_UPDATES,
  SOURCES,
  VISA_FREE_PERMIT_BAN,
  WORK_BASES,
  WORK_KINDS,
  countryByCode,
  stayByKey,
  type CountryGroup,
  type WorkKind,
} from '@/lib/hr/legalization/data'
import { CHEATSHEET, CHEAT_TOPICS, type CheatTopic } from '@/lib/hr/legalization/cheatsheet'
import {
  addDays,
  assess,
  hiringPaths,
  isPath,
  legalStatus,
  legalText,
  needsLegalization,
  shortStay,
  staysFor,
  type InfoSection,
  type Verdict,
} from '@/lib/hr/legalization/assess'
import { todayPl } from '@/lib/hr/attendance/medical'
import type { Worker } from '@/lib/hr/attendance/types'
import { InfoTip } from '@/components/personal/info-tip'
import { Annex1Dialog } from '@/components/hr/annex1-dialog'

const plDate = (d: string) => d.split('-').reverse().join('.')
const QUICK = ['UA', 'BY', 'MD', 'AM', 'GE', 'CO', 'IN', 'PH', 'UZ', 'DE']

export default function LegalizationPage() {
  return (
    <Suspense fallback={<div className="p-8">Ładowanie...</div>}>
      <LegalizationInner />
    </Suspense>
  )
}

function LegalizationInner() {
  const params = useSearchParams()
  const router = useRouter()
  const [tab, setTab] = useState(params.get('tab') ?? 'guide')
  const [prefill, setPrefill] = useState<{ country: string; stay: string } | null>(null)

  const changeTab = (t: string) => {
    setTab(t)
    router.replace(`/hr/legalizacja?tab=${t}`, { scroll: false })
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold">
            Legalizacja pobytu i pracy cudzoziemców{' '}
            <InfoTip icon="help" label="Co tu widać?">
              Wybierz obywatelstwo i sytuację, a przewodnik pokaże podstawę zatrudnienia, procedurę, dokumenty, terminy
              i pułapki.
            </InfoTip>
          </h1>
        </div>
        <Badge variant="outline" className="whitespace-nowrap text-sm" title={LEGAL_STATE.note}>
          Stan prawny na {plDate(LEGAL_STATE.date)} r.
        </Badge>
      </div>

      {LEGAL_UPDATES[0] && (
        <button
          onClick={() => changeTab('news')}
          className="flex w-full items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-left text-sm text-amber-900 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100 dark:hover:bg-amber-900"
        >
          <Newspaper className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            <b>Nowość od {plDate(LEGAL_UPDATES[0].effective)} r.:</b> {LEGAL_UPDATES[0].title}.{' '}
            <span className="underline">Szczegóły</span>
          </span>
        </button>
      )}

      <Tabs value={tab} onValueChange={changeTab}>
        <TabsList className="flex h-auto flex-wrap justify-start">
          <TabsTrigger value="guide">
            <Compass className="mr-2 h-4 w-4" /> Przewodnik
          </TabsTrigger>
          <TabsTrigger value="calc">
            <CalendarRange className="mr-2 h-4 w-4" /> Kalkulator 90/180
          </TabsTrigger>
          <TabsTrigger value="workers">
            <Users className="mr-2 h-4 w-4" /> Cudzoziemcy w firmie
          </TabsTrigger>
          <TabsTrigger value="cheat">
            <BookOpen className="mr-2 h-4 w-4" /> Ściąga
          </TabsTrigger>
          <TabsTrigger value="news">
            <Newspaper className="mr-2 h-4 w-4" /> Zmiany w przepisach
          </TabsTrigger>
        </TabsList>

        <TabsContent value="guide" className="mt-4">
          <Guide key={prefill ? `${prefill.country}-${prefill.stay}` : 'empty'} prefill={prefill} />
        </TabsContent>
        <TabsContent value="calc" className="mt-4">
          <ShortStayCalculator />
        </TabsContent>
        <TabsContent value="workers" className="mt-4">
          <ForeignWorkers
            onCheck={(country, stay) => {
              setPrefill({ country, stay })
              changeTab('guide')
            }}
          />
        </TabsContent>
        <TabsContent value="cheat" className="mt-4">
          <Cheatsheet />
        </TabsContent>
        <TabsContent value="news" className="mt-4">
          <News />
        </TabsContent>
      </Tabs>

      <p className="text-xs text-muted-foreground">
        Materiał pomocniczy biura na podstawie prezentacji „Legalizacja cudzoziemców — pobyt i praca” (stan na
        18.08.2026 r.), rozporządzenia Dz.U. 2026 poz. 1072 i tekstu jednolitego ustawy (Dz.U. 2026 poz. 1603). W
        nietypowej sytuacji sprawdź aktualny tekst przepisów albo zapytaj w urzędzie.
      </p>
    </div>
  )
}

const VERDICT_STYLE: Record<Verdict, { box: string; icon: React.ReactNode; label: string }> = {
  ok: {
    box: 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-100',
    icon: <CheckCircle2 className="h-5 w-5" />,
    label: 'Można zatrudnić',
  },
  basis: {
    box: 'border-sky-300 bg-sky-50 text-sky-900 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-100',
    icon: <FileText className="h-5 w-5" />,
    label: 'Potrzebna podstawa pracy',
  },
  check: {
    box: 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100',
    icon: <CircleHelp className="h-5 w-5" />,
    label: 'Sprawdź dokument',
  },
  blocked: {
    box: 'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-rose-950 dark:text-rose-100',
    icon: <XCircle className="h-5 w-5" />,
    label: 'Nie dopuszczać do pracy',
  },
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 font-medium">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-xs text-primary-foreground">
          {n}
        </span>
        {title}
      </div>
      {children}
    </div>
  )
}

function Choice({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-full rounded-md border px-3 py-2 text-left text-sm transition-colors ${
        active ? 'border-primary bg-primary/10 font-medium' : 'hover:bg-muted'
      }`}
    >
      {children}
    </button>
  )
}

function Guide({ prefill }: { prefill: { country: string; stay: string } | null }) {
  const [country, setCountry] = useState(prefill?.country ?? '')
  const [stay, setStay] = useState(prefill?.stay ?? '')
  const [work, setWork] = useState<WorkKind>('standard')
  const [kartaPolaka, setKartaPolaka] = useState(false)
  const [startedBefore, setStartedBefore] = useState(false)
  const today = todayPl()

  const stays = useMemo(() => staysFor(country), [country])
  const c = countryByCode(country)
  const isEu = c?.group === 'eu' || c?.group === 'eea'

  useEffect(() => {
    if (isEu) setStay('eu')
    else if (stay && !stays.some(s => s.key === stay)) setStay('')
  }, [country]) // eslint-disable-line react-hooks/exhaustive-deps

  const result =
    country && stay ? assess({ country, stay, work, kartaPolaka, startedBeforeBan: startedBefore, today }) : null
  const paths = country && !result ? hiringPaths(country) : []
  const banCase = stay === 'visa_free' && VISA_FREE_PERMIT_BAN.countries.includes(country)
  const groups = Object.keys(COUNTRY_GROUP_LABELS) as CountryGroup[]

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <Card className="h-fit print:hidden">
        <CardContent className="space-y-6 pt-6">
          <Step n={1} title="Obywatelstwo">
            <Select value={country} onValueChange={setCountry}>
              <SelectTrigger>
                <SelectValue placeholder="Wybierz państwo" />
              </SelectTrigger>
              <SelectContent>
                {groups.map(g => (
                  <SelectGroup key={g}>
                    <SelectLabel>{COUNTRY_GROUP_LABELS[g]}</SelectLabel>
                    {COUNTRIES.filter(x => x.group === g).map(x => (
                      <SelectItem key={x.code} value={x.code}>
                        {x.name}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                ))}
              </SelectContent>
            </Select>
            <div className="flex flex-wrap gap-1.5">
              {QUICK.map(code => (
                <Button
                  key={code}
                  type="button"
                  size="sm"
                  variant={country === code ? 'default' : 'outline'}
                  className="h-7 px-2 text-xs"
                  onClick={() => setCountry(code)}
                >
                  {countryByCode(code)?.name}
                </Button>
              ))}
            </div>
          </Step>

          {country && !isEu && (
            <Step n={2} title="Na jakiej podstawie przebywa w Polsce?">
              <div className="space-y-1.5">
                {stays.map(s => (
                  <Choice key={s.key} active={stay === s.key} onClick={() => setStay(s.key)}>
                    {s.label}
                  </Choice>
                ))}
              </div>
            </Step>
          )}

          {country && !isEu && stay && stay !== 'none' && stay !== 'visa_tourist' && (
            <Step n={3} title="Jaka praca?">
              <div className="space-y-1.5">
                {WORK_KINDS.map(k => (
                  <Choice key={k.key} active={work === k.key} onClick={() => setWork(k.key)}>
                    {k.label}
                  </Choice>
                ))}
              </div>
              <label className="flex items-center gap-2 pt-2 text-sm">
                <Switch checked={kartaPolaka} onCheckedChange={setKartaPolaka} /> Ma ważną Kartę Polaka
              </label>
              {banCase && (
                <label className="flex items-start gap-2 text-sm">
                  <Switch checked={startedBefore} onCheckedChange={setStartedBefore} className="mt-0.5" />
                  <span>
                    Pracuje już na zezwoleniu i zaczął pracę w tym pobycie bezwizowym przed{' '}
                    {plDate(VISA_FREE_PERMIT_BAN.from)} r.
                  </span>
                </label>
              )}
            </Step>
          )}
        </CardContent>
      </Card>

      <div className="space-y-4">
        {!result ? (
          <>
            <Card>
              <CardContent className="flex flex-col items-center gap-2 py-12 text-center text-muted-foreground">
                <Compass className="h-8 w-8" />
                {country
                  ? 'Wybierz, na jakiej podstawie przebywa w Polsce, a tu pojawi się odpowiedź dla tej osoby.'
                  : 'Wybierz obywatelstwo i podstawę pobytu, a tu pojawi się odpowiedź.'}
              </CardContent>
            </Card>
            {paths.map(x => (
              <InfoSectionCard key={x.key} section={x} />
            ))}
          </>
        ) : (
          <>
            <div className={`rounded-lg border p-4 ${VERDICT_STYLE[result.verdict].box}`}>
              <div className="flex items-center gap-2 text-sm font-medium uppercase tracking-wide">
                {VERDICT_STYLE[result.verdict].icon} {VERDICT_STYLE[result.verdict].label}
              </div>
              <div className="mt-1 text-lg font-semibold">{result.headline}</div>
            </div>

            {result.warnings.length > 0 && (
              <Card className="border-amber-300 dark:border-amber-700">
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <AlertTriangle className="h-4 w-4 text-amber-700 dark:text-amber-400" /> Na co uważać
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <ul className="list-disc space-y-1 pl-5 text-sm">
                    {result.warnings.map(w => (
                      <li key={w}>{w}</li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            )}

            {result.verdict === 'blocked' &&
              result.sections.filter(isPath).map(x => <InfoSectionCard key={x.key} section={x} />)}

            {result.stay && (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">Pobyt: {result.stay.label}</CardTitle>
                </CardHeader>
                <CardContent>
                  <ul className="list-disc space-y-1 pl-5 text-sm">
                    {result.stay.points.map(p => (
                      <li key={p}>{p}</li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            )}

            {result.options.length > 0 && (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">Praca: podstawa zatrudnienia</CardTitle>
                  <CardDescription>Kliknij, żeby zobaczyć procedurę, dokumenty i terminy.</CardDescription>
                </CardHeader>
                <CardContent>
                  <Accordion type="single" collapsible defaultValue={result.options.find(o => o.recommended)?.basis}>
                    {result.options.map(o => {
                      const b = WORK_BASES[o.basis]
                      return (
                        <AccordionItem key={o.basis} value={o.basis}>
                          <AccordionTrigger className="text-left">
                            <span className="flex flex-wrap items-center gap-2">
                              <span className={o.blocked ? 'line-through opacity-60' : ''}>{b.title}</span>
                              {o.recommended && <Badge>zalecane</Badge>}
                              {o.blocked && <Badge variant="destructive">niedostępne</Badge>}
                            </span>
                          </AccordionTrigger>
                          <AccordionContent className="space-y-3 text-sm">
                            {o.blocked && (
                              <div className="flex gap-2 rounded-md bg-rose-50 p-2 text-rose-900 dark:bg-rose-950 dark:text-rose-100">
                                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" /> {o.blocked}
                              </div>
                            )}
                            {o.note && <div className="rounded-md bg-muted p-2">{o.note}</div>}
                            <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[9rem_1fr]">
                              <dt className="text-muted-foreground">Kto składa</dt>
                              <dd>{b.who}</dd>
                              <dt className="text-muted-foreground">Gdzie</dt>
                              <dd>{b.where}</dd>
                              <dt className="text-muted-foreground">Opłata</dt>
                              <dd>{b.fee}</dd>
                              <dt className="text-muted-foreground">Ile trwa</dt>
                              <dd>{b.timing}</dd>
                              <dt className="text-muted-foreground">Na jak długo</dt>
                              <dd>{b.duration}</dd>
                            </dl>
                            <ListBlock title="Dokumenty" items={b.documents} />
                            <ListBlock title="Kolejne kroki" items={b.steps} />
                            <ListBlock title="Terminy zgłoszeń" items={b.deadlines} />
                          </AccordionContent>
                        </AccordionItem>
                      )
                    })}
                  </Accordion>
                </CardContent>
              </Card>
            )}

            {result.sections
              .filter(x => result.verdict !== 'blocked' || !isPath(x))
              .map(x => (
                <InfoSectionCard key={x.key} section={x} />
              ))}

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Zawsze</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="list-disc space-y-1 pl-5 text-sm">
                  {result.rules.map(r => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              </CardContent>
            </Card>

            <details className="rounded-lg border p-3 text-sm">
              <summary className="cursor-pointer font-medium">Podstawa prawna ({result.sources.length})</summary>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
                {result.sources.map(s => (
                  <li key={s}>{SOURCES[s]}</li>
                ))}
              </ul>
            </details>

            <Button variant="outline" size="sm" onClick={() => window.print()} className="print:hidden">
              <Printer className="mr-2 h-4 w-4" /> Drukuj wynik
            </Button>
          </>
        )}
      </div>
    </div>
  )
}

function InfoSectionCard({ section }: { section: InfoSection }) {
  const accent = isPath(section)
    ? 'border-primary/40'
    : section.key === 'agency'
      ? 'border-violet-300 dark:border-violet-800'
      : ''
  return (
    <Card className={accent}>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{section.title}</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="list-disc space-y-1 pl-5 text-sm">
          {section.items.map(i => (
            <li key={i}>{i}</li>
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}

function ListBlock({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null
  return (
    <div>
      <div className="font-medium">{title}</div>
      <ul className="mt-1 list-disc space-y-0.5 pl-5">
        {items.map(i => (
          <li key={i}>{i}</li>
        ))}
      </ul>
    </div>
  )
}

function ShortStayCalculator() {
  const today = todayPl()
  const [on, setOn] = useState(today)
  const [rows, setRows] = useState<{ entry: string; exit: string }[]>([{ entry: '', exit: '' }])
  const set = (i: number, k: 'entry' | 'exit', v: string) =>
    setRows(r => r.map((x, j) => (j === i ? { ...x, [k]: v } : x)))
  const periods = rows.filter(r => r.entry).map(r => ({ entry: r.entry, exit: r.exit || null }))
  const res = periods.length ? shortStay(periods, on) : null

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Pobyty w strefie Schengen</CardTitle>
          <CardDescription>
            Ruch bezwizowy i wiza C: maks. 90 dni w każdym ruchomym okresie 180 dni. Dzień wjazdu i wyjazdu liczą się
            jako dni pobytu. Pustą datę wyjazdu zostaw, gdy osoba nadal jest w Polsce.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {rows.map((r, i) => (
            <div key={i} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
              <div className="space-y-1">
                <Label className="text-xs">Wjazd</Label>
                <Input aria-label="Wjazd" type="date" value={r.entry} onChange={e => set(i, 'entry', e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Wyjazd</Label>
                <Input aria-label="Wyjazd" type="date" value={r.exit} onChange={e => set(i, 'exit', e.target.value)} />
              </div>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Usuń pobyt"
                onClick={() => setRows(x => (x.length > 1 ? x.filter((_, j) => j !== i) : [{ entry: '', exit: '' }]))}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ))}
          <Button variant="outline" size="sm" onClick={() => setRows(x => [...x, { entry: '', exit: '' }])}>
            <Plus className="mr-1 h-4 w-4" /> Dodaj pobyt
          </Button>
          <div className="space-y-1 pt-2">
            <Label className="text-xs">Stan na dzień</Label>
            <Input
              aria-label="Stan na dzień"
              type="date"
              value={on}
              onChange={e => e.target.value && setOn(e.target.value)}
              className="w-48"
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Wynik</CardTitle>
          <CardDescription>
            Okno: {plDate(addDays(on, -179))} – {plDate(on)}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {!res ? (
            <p className="text-sm text-muted-foreground">Wpisz co najmniej datę wjazdu.</p>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-lg border p-3">
                  <div className="text-xs text-muted-foreground">Wykorzystane dni</div>
                  <div className={`text-3xl font-bold ${res.overstay ? 'text-rose-600' : ''}`}>{res.used}</div>
                </div>
                <div className="rounded-lg border p-3">
                  <div className="text-xs text-muted-foreground">Zostało dni</div>
                  <div
                    className={`text-3xl font-bold ${res.left <= 7 ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400'}`}
                  >
                    {res.left}
                  </div>
                </div>
              </div>
              {res.overstay && (
                <div className="rounded-md bg-rose-50 p-3 text-sm text-rose-900 dark:bg-rose-950 dark:text-rose-100">
                  Limit 90 dni przekroczony o {res.used - 90} dni: pobyt jest nielegalny, nie dopuszczaj do pracy.
                </div>
              )}
              {res.lastLegalDay && (
                <div className="rounded-md bg-muted p-3 text-sm">
                  Jeśli zostanie bez przerwy, ostatni dzień legalnego pobytu to <b>{plDate(res.lastLegalDay)}</b>.
                </div>
              )}
              <p className="text-xs text-muted-foreground">
                Kalkulator nie sprawdza warunków wjazdu ani tego, czy dane państwo korzysta z ruchu bezwizowego. Pobyt
                na wizie D lub karcie pobytu w Polsce nie wlicza się do 90/180.
              </p>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

function ForeignWorkers({ onCheck }: { onCheck: (country: string, stay: string) => void }) {
  const { activeCompany } = useApp()
  const [workers, setWorkers] = useState<Worker[] | null>(null)
  const today = todayPl()

  useEffect(() => {
    if (!activeCompany) return
    fetch(`/api/hr/attendance/workers?companyId=${encodeURIComponent(activeCompany.id)}`)
      .then(r => (r.ok ? r.json() : { workers: [] }))
      .then(d => setWorkers(d.workers ?? []))
      .catch(() => setWorkers([]))
  }, [activeCompany])

  if (!workers) return <div className="p-4 text-sm text-muted-foreground">Ładowanie...</div>
  const foreign = workers.filter(w => needsLegalization(w))
  const unknown = workers.filter(w => w.active && !w.citizenship)

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Cudzoziemcy spoza UE w kartotece</CardTitle>
          <CardDescription>
            Obywatelstwo, podstawę pobytu i pracy oraz daty ważności wpisujesz w kartotece osoby (Listy obecności →
            Kartoteka → Edytuj). Przypomnienie w aplikacji i e-mailem przychodzi 30 i 7 dni przed końcem pobytu lub
            prawa do pracy. Przycisk „Załącznik nr 1” przygotowuje dane firmy i pracy do formularza pracodawcy w MOS
            (pobyt czasowy i praca).
          </CardDescription>
        </CardHeader>
        <CardContent>
          {foreign.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nikt w kartotece nie ma wpisanego obywatelstwa spoza UE/EOG.
            </p>
          ) : (
            <div className="divide-y">
              {foreign.map(w => {
                const s = legalStatus(w, today)
                const color =
                  s.status === 'expired' || s.status === 'missing'
                    ? 'text-rose-600'
                    : s.status === 'expiring'
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-muted-foreground'
                return (
                  <div key={w.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <div className="font-medium">
                        {w.last_name} {w.first_name}
                        {!w.active && (
                          <Badge variant="outline" className="ml-2">
                            nieaktywna
                          </Badge>
                        )}
                      </div>
                      <div className="text-sm text-muted-foreground">
                        {[
                          countryByCode(w.citizenship)?.name,
                          stayByKey(w.stay_basis)?.label,
                          w.work_basis && WORK_BASES[w.work_basis as keyof typeof WORK_BASES]?.short,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                      <div className={`text-sm ${color}`}>{legalText(s)}</div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {activeCompany && <Annex1Dialog company={activeCompany} worker={w} />}
                      {w.stay_basis && (
                        <Button variant="outline" size="sm" onClick={() => onCheck(w.citizenship!, w.stay_basis!)}>
                          <Compass className="mr-1 h-4 w-4" /> Sprawdź
                        </Button>
                      )}
                      <Button variant="outline" size="sm" asChild>
                        <Link href={`/hr/attendance?tab=workers&edit=${w.id}`}>Kartoteka</Link>
                      </Button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>
      {unknown.length > 0 && (
        <p className="text-sm text-muted-foreground">
          {unknown.length} aktywnych osób nie ma wpisanego obywatelstwa. Uzupełnij je w kartotece, żeby aplikacja
          pilnowała terminów cudzoziemców.
        </p>
      )}
    </div>
  )
}

function Cheatsheet() {
  const [q, setQ] = useState('')
  const [topic, setTopic] = useState<CheatTopic | 'all'>('all')
  const needle = q.trim().toLowerCase()
  const slides = CHEATSHEET.filter(s => s.slide > 1)
    .filter(s => topic === 'all' || s.topic === topic)
    .filter(s => !needle || JSON.stringify(s).toLowerCase().includes(needle))
  const updatesFor = (n: number) => LEGAL_UPDATES.filter(u => u.slides.includes(n))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <div className="relative">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            value={q}
            onChange={e => setQ(e.target.value)}
            placeholder="Szukaj, np. CUKR, 400 грн, sezonowa"
            className="w-72 pl-8"
          />
        </div>
        <Button size="sm" variant={topic === 'all' ? 'default' : 'outline'} onClick={() => setTopic('all')}>
          Wszystko
        </Button>
        {(Object.keys(CHEAT_TOPICS) as CheatTopic[]).map(t => (
          <Button key={t} size="sm" variant={topic === t ? 'default' : 'outline'} onClick={() => setTopic(t)}>
            {CHEAT_TOPICS[t]}
          </Button>
        ))}
        <Button size="sm" variant="ghost" onClick={() => window.print()}>
          <Printer className="mr-1 h-4 w-4" /> Drukuj
        </Button>
      </div>
      {slides.length === 0 && <p className="text-sm text-muted-foreground">Nic nie znaleziono.</p>}
      <div className="grid gap-4 xl:grid-cols-2">
        {slides.map(s => (
          <Card key={s.slide} className="break-inside-avoid">
            <CardHeader className="pb-2">
              <CardTitle className="text-base">{s.title}</CardTitle>
              {s.subtitle && <CardDescription>{s.subtitle}</CardDescription>}
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {updatesFor(s.slide).map(u => (
                <div
                  key={u.id}
                  className="rounded-md border border-amber-300 bg-amber-50 p-2 text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100"
                >
                  <b>Zmiana od {plDate(u.effective)} r.:</b> {u.summary[0]}
                </div>
              ))}
              <div className="grid gap-3 sm:grid-cols-2">
                {s.columns.map(c => (
                  <div key={c.heading}>
                    {c.heading && (
                      <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        {c.heading}
                      </div>
                    )}
                    <ul className="mt-1 list-disc space-y-0.5 pl-4">
                      {c.items.map(i => (
                        <li key={i}>{i}</li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
              {s.basis && <p className="text-xs text-muted-foreground">Podstawa prawna: {s.basis}</p>}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  )
}

function News() {
  return (
    <div className="space-y-4">
      {LEGAL_UPDATES.map(u => (
        <Card key={u.id}>
          <CardHeader>
            <CardTitle className="text-lg">{u.title}</CardTitle>
            <CardDescription>
              Ogłoszone {plDate(u.date)} r. · obowiązuje od {plDate(u.effective)} r.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <ul className="list-disc space-y-1.5 pl-5">
              {u.summary.map(s => (
                <li key={s}>{s}</li>
              ))}
            </ul>
            <p className="text-xs text-muted-foreground">
              Podstawa prawna: {SOURCES[u.source]}; {SOURCES['ustawa-praca']}, art. 3 ust. 4.
            </p>
          </CardContent>
        </Card>
      ))}
    </div>
  )
}
