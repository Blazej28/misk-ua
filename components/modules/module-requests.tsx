'use client'

import Link from 'next/link'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, GraduationCap, Hand, Loader2, Search } from 'lucide-react'
import { isSuperAdminOnlyModule, MODULE_PARENT, MODULES, moduleLabel, type ModuleKey } from '@/lib/modules'
import { ADDON_PRICE, modulePricing, type AddonStatus } from '@/lib/modules/addons'
import type { ModulePlans } from '@/lib/modules/plans'
import { findModules, flatText } from '@/lib/modules/catalog'
import type { ModuleRequest, PendingRequest } from '@/lib/modules/requests-server'
import { isCompanyAccountantRole } from '@/lib/auth/accountant-hidden'
import { refreshCompanyAccess, type MyCompanyAccess } from '@/lib/use-company-access'
import { stepsForLayout, TOURS } from '@/lib/tour/tours'
import { useTour } from '@/components/tour/tour-provider'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useToast } from '@/components/ui/use-toast'

const API = '/api/company-modules/prosby'

async function send(method: 'POST' | 'PATCH', body: Record<string, unknown>) {
  const r = await fetch(API, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const d = await r.json().catch(() => null)
  if (!r.ok) throw new Error(d?.error || 'Nie udało się zapisać')
  return d
}

/** Kto może poprosić szefa: osoba z firmy, która sama nie włącza modułów (nie Właściciel, nie księgowa). */
export const canAskForModule = (a: MyCompanyAccess | null | undefined) =>
  !!a && !a.isSuperAdmin && a.role !== 'company_owner' && !isCompanyAccountantRole(a.role)

/** Prośba do szefa: krótka wiadomość i wysłanie. */
export function AskForModuleDialog({
  companyId,
  moduleKey,
  onClose,
  onSent,
}: {
  companyId: string
  moduleKey: ModuleKey | null
  onClose: () => void
  onSent?: () => void
}) {
  const { toast } = useToast()
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => setNote(''), [moduleKey])
  const submit = async () => {
    setBusy(true)
    try {
      await send('POST', { companyId, module: moduleKey, note })
      toast({ title: 'Prośba wysłana do szefa', description: 'Damy Ci znać, gdy zdecyduje.' })
      onSent?.()
      onClose()
    } catch (e) {
      toast({ title: 'Błąd', description: (e as Error).message, variant: 'destructive' })
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog open={!!moduleKey} onOpenChange={o => !o && !busy && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Poproś szefa o moduł</DialogTitle>
          <DialogDescription>
            <span className="font-medium text-foreground">{moduleKey && moduleLabel(moduleKey)}</span>
            {' – '}
            <span>szef zobaczy prośbę i cenę, a potem zdecyduje. Ty nic nie płacisz.</span>
          </DialogDescription>
        </DialogHeader>
        <Textarea
          value={note}
          onChange={e => setNote(e.target.value)}
          maxLength={500}
          rows={3}
          aria-label="Do czego Ci się przyda (nieobowiązkowe)"
          placeholder="Do czego Ci się przyda (nieobowiązkowe)"
        />
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Anuluj
          </Button>
          <Button onClick={submit} disabled={busy}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Wyślij prośbę
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Samouczek wyłączonego modułu do przeczytania: jego ekranu nie da się jeszcze otworzyć, więc kroki są w oknie. */
function TourPreview({
  moduleKey,
  onClose,
  onAsk,
}: {
  moduleKey: ModuleKey | null
  onClose: () => void
  onAsk?: () => void
}) {
  const workspaceV2 = !!useTour()?.ctx.workspaceV2
  const [i, setI] = useState(0)
  useEffect(() => setI(0), [moduleKey])
  const steps = useMemo(() => {
    const tour = TOURS.find(t => t.module === moduleKey)
    return tour ? stepsForLayout(tour, workspaceV2) : []
  }, [moduleKey, workspaceV2])
  const step = steps[Math.min(i, steps.length - 1)]
  const last = i >= steps.length - 1
  return (
    <Dialog open={!!moduleKey && !!step} onOpenChange={o => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <GraduationCap className="h-5 w-5 text-primary" />
            {moduleKey && moduleLabel(moduleKey)}
          </DialogTitle>
          <DialogDescription>
            <span>Krok</span> {i + 1} / {steps.length}
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-32 space-y-2">
          <p className="font-semibold">{step?.title}</p>
          <p className="text-sm text-muted-foreground">{step?.body}</p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setI(i - 1)} disabled={i === 0}>
            <ArrowLeft className="mr-2 h-4 w-4" /> Wstecz
          </Button>
          {!last ? (
            <Button onClick={() => setI(i + 1)}>
              Dalej <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
          ) : onAsk ? (
            <Button onClick={onAsk}>Poproś szefa</Button>
          ) : (
            <Button onClick={onClose}>Zamknij</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** „Poproś szefa o moduł”: wyłączone moduły firmy z opisem, samouczkiem i prośbą. */
export function AskForModules({ companyId, access }: { companyId: string; access: MyCompanyAccess }) {
  const { toast } = useToast()
  const [mine, setMine] = useState<ModuleRequest[]>([])
  const [query, setQuery] = useState('')
  const [asking, setAsking] = useState<ModuleKey | null>(null)
  const [watching, setWatching] = useState<ModuleKey | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    const r = await fetch(`${API}?companyId=${encodeURIComponent(companyId)}`, { cache: 'no-store' }).catch(() => null)
    const d = r?.ok ? await r.json().catch(() => null) : null
    if (d) setMine(d.mine ?? [])
  }, [companyId])
  useEffect(() => void load(), [load])

  const list = useMemo(() => {
    const off = MODULES.filter(
      m =>
        access.modules?.[m.key] === false &&
        // Wyłączone tylko tej osobie: moduł w firmie działa, dostęp nadaje się w „Dostępach firmy”
        access.personalModules?.[m.key] !== 'none' &&
        !isSuperAdminOnlyModule(m.key) &&
        m.key !== 'app_footer',
    ).sort((a, b) => a.label.localeCompare(b.label, 'pl'))
    const q = flatText(query).trim()
    if (!q) return off
    const byWords = new Set(findModules(query))
    return off.filter(m => byWords.has(m.key) || flatText(`${m.label} ${m.hint}`).includes(` ${q}`))
  }, [access.modules, access.personalModules, query])

  const cancel = async (r: ModuleRequest) => {
    setBusy(r.id)
    try {
      await send('PATCH', { companyId, id: r.id, action: 'cofnij' })
    } catch (e) {
      toast({ title: 'Błąd', description: (e as Error).message, variant: 'destructive' })
    }
    await load()
    setBusy(null)
  }

  return (
    <Card>
      <CardContent className="p-0">
        <div className="border-b px-4 py-3 sm:px-6">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Szukaj modułu"
              aria-label="Szukaj modułu do włączenia"
              className="pl-8"
            />
          </div>
        </div>
        <div className="divide-y">
          {list.map(m => {
            const req = mine.find(r => r.module_key === m.key && r.status === 'pending')
            const declined = !req && mine.some(r => r.module_key === m.key && r.status === 'declined')
            return (
              <div key={m.key} className="space-y-2 px-4 py-3 sm:px-6">
                <div>
                  <p className="font-medium">{m.label}</p>
                  <p className="text-sm text-muted-foreground">{m.hint}</p>
                  {declined && <p className="text-xs text-muted-foreground">Szef odpowiedział: nie teraz</p>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {TOURS.some(t => t.module === m.key) && (
                    <Button size="sm" variant="outline" onClick={() => setWatching(m.key)}>
                      <GraduationCap className="mr-2 h-4 w-4" /> Zobacz, jak działa
                    </Button>
                  )}
                  {req ? (
                    <>
                      <span className="text-sm font-medium text-emerald-800 dark:text-emerald-300">
                        Prośba czeka na decyzję szefa
                      </span>
                      <Button size="sm" variant="ghost" disabled={busy === req.id} onClick={() => cancel(req)}>
                        Wycofaj prośbę
                      </Button>
                    </>
                  ) : (
                    <Button size="sm" onClick={() => setAsking(m.key)}>
                      <Hand className="mr-2 h-4 w-4" /> Poproś szefa
                    </Button>
                  )}
                </div>
              </div>
            )
          })}
          {list.length === 0 && (
            <p className="px-4 py-6 text-sm text-muted-foreground sm:px-6">
              {query ? 'Nie ma pasującego modułu.' : 'Twoja firma ma włączone wszystkie moduły.'}
            </p>
          )}
        </div>
      </CardContent>
      <AskForModuleDialog companyId={companyId} moduleKey={asking} onClose={() => setAsking(null)} onSent={load} />
      <TourPreview
        moduleKey={watching}
        onClose={() => setWatching(null)}
        onAsk={
          mine.some(r => r.module_key === watching && r.status === 'pending')
            ? undefined
            : () => {
                setAsking(watching)
                setWatching(null)
              }
        }
      />
    </Card>
  )
}

/** Koszt włączenia widoczny przed decyzją; dokładny stan (darmowy okres, pakiet) liczy serwer. */
function priceText(key: ModuleKey, status: AddonStatus | undefined, plans: ModulePlans | null | undefined): string {
  if (!plans) return 'Nie udało się wczytać ceny. Odśwież stronę.'
  if (modulePricing(key, plans) === 'free') return 'Darmowy'
  if (modulePricing(key, plans) === 'package') return 'W cenie pakietu'
  if (status === 'locked') return 'Do pakietu Start nie można go dokupić. Wybierz wyższy pakiet w „Pakiet MiSK”.'
  if (status === 'free') return 'W Twojej firmie bez dopłaty'
  if (status === 'consent') return 'Darmowy okres już był. Włączysz go znowu za opłatą w „Pakiet MiSK”.'
  return `2 miesiące za darmo, potem ${ADDON_PRICE} грн netto miesięcznie, jeśli zostawisz`
}

/** „Prośby o moduły”: Właściciel włącza albo odmawia, Administrator widzi, kto o co prosi. Bez próśb karty nie ma. */
export function ModuleRequestsInbox({ companyId }: { companyId: string }) {
  const { toast } = useToast()
  const [data, setData] = useState<{
    pending: PendingRequest[]
    canDecide: boolean
    addonStatus?: Partial<Record<ModuleKey, AddonStatus>>
    plans?: ModulePlans | null
  } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const box = useRef<HTMLElement>(null)

  const load = useCallback(async () => {
    const r = await fetch(`${API}?companyId=${encodeURIComponent(companyId)}`, { cache: 'no-store' }).catch(() => null)
    const d = r?.ok ? await r.json().catch(() => null) : null
    if (d?.pending) setData(d)
  }, [companyId])
  useEffect(() => void load(), [load])

  // Link z powiadomienia (#prosby): karta pojawia się dopiero po wczytaniu, więc przewijamy tutaj
  const shown = !!data?.pending.length
  useEffect(() => {
    if (shown && window.location.hash === '#prosby') box.current?.scrollIntoView({ block: 'start' })
  }, [shown])

  if (!data?.pending.length) return null

  const decide = async (r: PendingRequest, on: boolean) => {
    setBusy(r.id)
    try {
      await send('PATCH', { companyId, id: r.id, action: on ? 'wlacz' : 'nie-teraz' })
      if (on) refreshCompanyAccess(companyId)
      toast({
        title: on ? `Włączono: ${moduleLabel(r.module_key)}` : 'Odpowiedź wysłana: nie teraz',
        description: on && r.needsAccess ? 'Nadaj jeszcze tej osobie dostęp w „Dostępach firmy”.' : undefined,
      })
    } catch (e) {
      toast({ title: 'Błąd', description: (e as Error).message, variant: 'destructive' })
    }
    await load()
    setBusy(null)
  }

  return (
    <section id="prosby" ref={box} className="scroll-mt-20 space-y-3">
      <div>
        <h2 className="text-lg font-semibold">Prośby o moduły</h2>
        <p className="text-sm text-muted-foreground">
          Osoby z firmy proszą o włączenie tych modułów. Bez Twojej zgody nic się nie włączy.
        </p>
      </div>
      <Card>
        <CardContent className="divide-y p-0">
          {data.pending.map(r => {
            const status = data.addonStatus?.[r.module_key]
            const parent = MODULE_PARENT[r.module_key]
            return (
              <div key={r.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 sm:px-6">
                <div className="min-w-0 flex-1 basis-64 space-y-0.5">
                  <p className="font-medium">{moduleLabel(r.module_key)}</p>
                  <p className="text-sm">
                    <span className="text-muted-foreground">Prosi:</span> <span data-no-i18n>{r.name}</span>
                  </p>
                  {r.note && (
                    <p className="text-sm text-muted-foreground" data-no-i18n>
                      „{r.note}”
                    </p>
                  )}
                  <p className="text-sm font-medium text-emerald-800 dark:text-emerald-300">
                    {priceText(r.module_key, status, data.plans)}
                  </p>
                  {parent && (
                    <p className="text-xs text-muted-foreground">
                      To część modułu „{moduleLabel(parent)}” – w razie potrzeby włączy się razem z nim.
                    </p>
                  )}
                  {r.needsAccess && (
                    <p className="text-xs text-muted-foreground">
                      Rola tej osoby nie obejmuje tego modułu.{' '}
                      <Link href="/client/my-accountants" className="text-primary hover:underline">
                        Nadaj dostęp w „Dostępach firmy”
                      </Link>
                    </p>
                  )}
                </div>
                {data.canDecide ? (
                  <div className="flex gap-2">
                    <Button size="sm" disabled={busy !== null} onClick={() => decide(r, true)}>
                      {busy === r.id && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                      Włącz moduł
                    </Button>
                    <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => decide(r, false)}>
                      Nie teraz
                    </Button>
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">Decyduje właściciel firmy</p>
                )}
              </div>
            )
          })}
        </CardContent>
      </Card>
    </section>
  )
}
