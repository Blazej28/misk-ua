'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Loader2, Search, Sparkles, X } from 'lucide-react'
import { IS_UA } from '@/lib/country'
import { MODULES, isSuperAdminOnlyModule, moduleLabel, type ModuleKey } from '@/lib/modules'
import {
  findModules,
  flatText,
  MODULE_CATEGORIES,
  MODULE_INFO,
  MODULE_TABS,
  type ModuleCategory,
} from '@/lib/modules/catalog'
import { ADDON_PRICE, modulePricing, type AddonStatus } from '@/lib/modules/addons'
import { includedLabel, type ModulePlans } from '@/lib/modules/plans'
import type { RecommendedModule } from '@/lib/modules/recommend'
import { saveModule, setHiddenInMyMenu } from '@/lib/modules/toggle-client'
import { ADDON_PRICES_LINE } from '@/components/modules/package-addons'
import type { MyCompanyAccess } from '@/lib/use-company-access'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { useToast } from '@/components/ui/use-toast'

type ModuleItem = (typeof MODULES)[number]
type Tab = 'all' | 'on' | 'paid' | 'free' | ModuleCategory

const PRICE_BADGE = {
  paid: {
    label: `Płatny: ${ADDON_PRICE} грн netto / mies.`,
    className: 'border-amber-500 text-amber-800 dark:text-amber-300',
  },
  package: { label: 'W cenie pakietu', className: 'text-muted-foreground' },
  free: { label: 'Darmowy', className: 'border-emerald-600 text-emerald-800 dark:text-emerald-300' },
} as const

/** Co płatny moduł oznacza dla tej firmy; `on` – podpis pasuje tylko do takiego stanu przełącznika. */
const STATUS_NOTE: Record<AddonStatus, { text: string; on?: boolean }> = {
  offer: { text: `2 miesiące za darmo, potem ${ADDON_PRICE} грн netto miesięcznie, jeśli zostawisz`, on: false },
  locked: { text: 'Do pakietu Start nie można go dokupić. Wybierz wyższy pakiet w „Pakiet MiSK”.', on: false },
  consent: { text: 'Darmowy okres już był. Włączysz go znowu za opłatą w „Pakiet MiSK”.', on: false },
  trial: { text: 'Trwa darmowy okres. Termin i decyzja są w „Pakiet MiSK”.', on: true },
  active: { text: 'Zostajesz z tym modułem za opłatą. Szczegóły są w „Pakiet MiSK”.', on: true },
  free: { text: 'W Twojej firmie bez dopłaty' },
}

/** Dłuższy opis jest skrócony do dwóch linii i ma przycisk „Więcej”. */
const LONG_HINT = 150

/**
 * Lista modułów firmy: wyszukiwarka i zakładki u góry, pod nimi moduły polecane dla PKD firmy, niżej wszystkie
 * alfabetycznie. Zmienia Właściciel firmy albo superadmin; Administrator widzi stan, ale nie może go zmienić.
 */
export function ModulesSettings({ companyId, access }: { companyId: string; access: MyCompanyAccess }) {
  const { toast } = useToast()
  const [saving, setSaving] = useState<ModuleKey | null>(null)
  const [local, setLocal] = useState<Partial<Record<ModuleKey, boolean>>>({})
  const [query, setQuery] = useState('')
  const [tab, setTab] = useState<Tab>('all')
  const [open, setOpen] = useState<ModuleKey[]>([])
  const [advice, setAdvice] = useState<{
    hasPkd: boolean
    recommended: RecommendedModule[]
    addonStatus: Partial<Record<ModuleKey, AddonStatus>>
    plans: ModulePlans | null
  } | null>(null)
  const canEdit = access.isSuperAdmin || access.role === 'company_owner'
  const plans = advice?.plans ?? null
  const isOn = (k: ModuleKey) => local[k] ?? access.modules?.[k] !== false

  const [adviceVersion, setAdviceVersion] = useState(0)
  const [fetchingPkd, setFetchingPkd] = useState(false)

  useEffect(() => setAdvice(null), [companyId])
  useEffect(() => {
    let cancelled = false
    fetch(`/api/company-modules?companyId=${encodeURIComponent(companyId)}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (!cancelled && d)
          setAdvice({
            hasPkd: !!d.hasPkd,
            recommended: d.recommended ?? [],
            addonStatus: d.addonStatus ?? {},
            plans: d.plans ?? null,
          })
      })
      .catch(() => null)
    return () => {
      cancelled = true
    }
  }, [companyId, adviceVersion])

  const all = MODULES.filter(m => !isSuperAdminOnlyModule(m.key) || access.isSuperAdmin || isOn(m.key)).sort((a, b) =>
    a.label.localeCompare(b.label, 'pl'),
  )
  // Szukanie po nazwie, opisie i słowach z katalogu (np. „pracownicy” → Kadry i płace), zawsze we wszystkich modułach
  const q = flatText(query).trim()
  const byWords = useMemo(() => new Set(findModules(query)), [query])
  const list = q
    ? all.filter(m => byWords.has(m.key) || flatText(`${m.label} ${m.hint}`).includes(` ${q}`))
    : all.filter(m => {
        if (tab === 'all') return true
        if (tab === 'on') return isOn(m.key)
        if (tab === 'paid' || tab === 'free') return !!plans && modulePricing(m.key, plans) === tab
        return MODULE_INFO[m.key].category === tab
      })
  const recommended =
    !q && tab === 'all'
      ? (advice?.recommended ?? []).flatMap(r => {
          const m = all.find(x => x.key === r.key)
          return m ? [{ m, code: r.code }] : []
        })
      : []

  const tabs: { key: Tab; label: string }[] = [
    { key: 'all', label: 'Wszystkie' },
    { key: 'on', label: 'Włączone' },
    { key: 'paid', label: 'Płatne' },
    { key: 'free', label: 'Darmowe' },
    ...(Object.keys(MODULE_CATEGORIES) as ModuleCategory[]).map(c => ({ key: c, label: MODULE_TABS[c] })),
  ]

  const toggle = async (key: ModuleKey, on: boolean) => {
    setSaving(key)
    try {
      const changed = await saveModule(companyId, key, on)
      setLocal(l => ({ ...l, ...changed }))
      setAdviceVersion(v => v + 1)
      const label = MODULES.find(m => m.key === key)?.label
      toast({
        title: on ? `Włączono: ${label}` : `Wyłączono: ${label}`,
        description: on ? undefined : 'Dane modułu zostają w programie.',
      })
    } catch (e) {
      toast({ title: 'Błąd', description: (e as Error).message, variant: 'destructive' })
    } finally {
      setSaving(null)
    }
  }

  // Wyłączenie najpierw pyta o zasięg: wiele osób chce tylko krótszego menu u siebie, a nie zabrać moduł całej firmie
  const [turningOff, setTurningOff] = useState<ModuleKey | null>(null)
  const canHide = !access.isSuperAdmin
  const change = (key: ModuleKey, on: boolean) =>
    on || !canHide || key === 'app_footer' ? toggle(key, on) : setTurningOff(key)
  const hideForMe = async (key: ModuleKey) => {
    setTurningOff(null)
    setSaving(key)
    try {
      await setHiddenInMyMenu(companyId, key, true)
      toast({
        title: `Schowano u Ciebie: ${moduleLabel(key)}`,
        description: 'W firmie moduł działa dalej. Przywrócisz go w „Moduły w moim menu”.',
      })
    } catch (e) {
      toast({ title: 'Błąd', description: (e as Error).message, variant: 'destructive' })
    } finally {
      setSaving(null)
    }
  }

  const row = (m: ModuleItem, group: string, note: string) => {
    const id = `module-${group}-${m.key}`
    const long = m.hint.length > LONG_HINT
    const expanded = open.includes(m.key)
    // W UA nie ma jeszcze cennika w hrywnach: wszystkie moduły są w cenie, więc bez znaczka z ceną.
    const price = !IS_UA && plans && PRICE_BADGE[modulePricing(m.key, plans)]
    const plan = plans?.[m.key]
    const included = !IS_UA && plan && includedLabel(plan)
    const status = advice?.addonStatus[m.key]
    const statusNote = status ? STATUS_NOTE[status] : null
    return (
      <div key={id} className="flex items-start justify-between gap-4 px-4 py-3 sm:px-6">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <label htmlFor={id} className={`font-medium ${canEdit ? 'cursor-pointer' : ''}`}>
              {m.label}
            </label>
            {price && (
              <Badge variant="outline" className={price.className}>
                {price.label}
              </Badge>
            )}
          </div>
          <p className="text-xs text-muted-foreground">{note}</p>
          {isOn(m.key) && (access.hiddenModules ?? []).includes(m.key) && (
            <p className="text-xs text-muted-foreground">Schowany w Twoim menu</p>
          )}
          {included && (
            <p className="text-xs text-muted-foreground">
              <span>{included.text}</span>
              {included.packages && <span data-no-i18n> {included.packages}</span>}
            </p>
          )}
          {statusNote && (statusNote.on === undefined || statusNote.on === isOn(m.key)) && (
            <p className="text-xs font-medium text-emerald-800 dark:text-emerald-300">{statusNote.text}</p>
          )}
          <p className={`mt-0.5 text-sm text-muted-foreground ${long && !expanded ? 'line-clamp-2' : ''}`}>{m.hint}</p>
          <div className="flex gap-4">
            {isOn(m.key) && (
              <Link href={MODULE_INFO[m.key].href} className="mt-1 text-sm text-primary hover:underline">
                Otwórz
              </Link>
            )}
            {long && (
              <button
                type="button"
                className="mt-1 text-sm text-muted-foreground hover:underline"
                aria-expanded={expanded}
                aria-label={`${expanded ? 'Mniej' : 'Więcej'}: ${m.label}`}
                onClick={() => setOpen(o => (expanded ? o.filter(k => k !== m.key) : [...o, m.key]))}
              >
                {expanded ? 'Mniej' : 'Więcej'}
              </button>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2 pt-0.5">
          {saving === m.key && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
          <Switch
            id={id}
            checked={isOn(m.key)}
            disabled={!canEdit || saving !== null || (isSuperAdminOnlyModule(m.key) && !access.isSuperAdmin)}
            onCheckedChange={v => change(m.key, v)}
            aria-label={m.label}
          />
        </div>
      </div>
    )
  }

  const heading = 'bg-muted/40 px-4 py-2 text-sm font-semibold sm:px-6'
  return (
    <Card>
      <CardContent className="p-0">
        <div className="space-y-3 border-b px-4 py-3 sm:px-6">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Szukaj modułu, np. magazyn, pracownicy, przetargi"
              aria-label="Szukaj modułu"
              className="px-8"
            />
            {query && (
              <button
                type="button"
                aria-label="Wyczyść szukanie"
                className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground"
                onClick={() => setQuery('')}
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          <div
            className="flex gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:pb-0"
            role="group"
            aria-label="Rodzaje modułów"
          >
            {tabs.map(t => {
              const active = !q && tab === t.key
              return (
                <Button
                  key={t.key}
                  type="button"
                  size="sm"
                  className="shrink-0"
                  variant={active ? 'default' : 'outline'}
                  aria-pressed={active}
                  onClick={() => {
                    setTab(t.key)
                    setQuery('')
                  }}
                >
                  {t.label}
                </Button>
              )
            })}
          </div>
          <p className="text-xs text-muted-foreground">
            Faktury, KSeF, koszty, VAT i JPK, podatki i ZUS, dokumenty i bank działają zawsze. Wyłączenie modułu chowa
            go wszystkim osobom w firmie oprócz księgowej; dane zostają.
          </p>
          {!IS_UA && (
            <p className="text-xs text-muted-foreground">
              {`Płatny moduł: 2 miesiące za darmo, potem ${ADDON_PRICES_LINE}. Nic nie płacisz, dopóki nie klikniesz „Zostaję z modułem” w „Pakiet MiSK”.`}
            </p>
          )}
        </div>
        {recommended.length > 0 && (
          <section aria-labelledby="moduly-polecane" className="border-b">
            <h3 id="moduly-polecane" className={`flex items-center gap-2 ${heading}`}>
              <Sparkles className="h-4 w-4 text-primary" /> Polecane dla Twojej firmy
            </h3>
            <div className="divide-y">{recommended.map(r => row(r.m, 'polecane', `Pasuje do PKD ${r.code}`))}</div>
          </section>
        )}
        <section aria-labelledby="moduly-lista">
          <h3 id="moduly-lista" className={heading}>
            {q ? 'Wyniki szukania' : tab === 'all' ? 'Wszystkie moduły' : tabs.find(t => t.key === tab)?.label}
          </h3>
          {list.length === 0 ? (
            <p className="px-4 py-6 text-sm text-muted-foreground sm:px-6">
              {q ? `Nie ma modułu pasującego do „${query}”.` : 'Nie ma tu żadnego modułu.'}
            </p>
          ) : (
            <div className="divide-y">{list.map(m => row(m, 'lista', MODULE_TABS[MODULE_INFO[m.key].category]))}</div>
          )}
        </section>
        {!canEdit && (
          <p className="border-t px-4 py-3 text-sm text-muted-foreground sm:px-6">
            Moduły włącza i wyłącza tylko właściciel firmy.
          </p>
        )}
      </CardContent>
      <AlertDialog open={!!turningOff} onOpenChange={o => !o && setTurningOff(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Komu wyłączyć ten moduł?</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="font-medium text-foreground">{turningOff && moduleLabel(turningOff)}</span>
              {' – '}
              <span>
                „Tylko u mnie” skraca Twoje menu, inni pracują dalej. „W całej firmie” zabiera moduł wszystkim oprócz
                księgowej i kończy opłatę za niego. Dane zostają.
              </span>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Anuluj</AlertDialogCancel>
            <Button
              variant="outline"
              onClick={() => {
                const key = turningOff!
                setTurningOff(null)
                void toggle(key, false)
              }}
            >
              W całej firmie
            </Button>
            <Button onClick={() => void hideForMe(turningOff!)}>Tylko u mnie</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  )
}
