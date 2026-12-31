'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { ArrowRight, CalendarCheck, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useApp } from '@/lib/context'
import { KIND_LABEL, dueLabel, type DayTask, type DayTaskKind } from '@/lib/moj-dzien/core'

interface DayData {
  today: string
  me: string
  tasks: DayTask[]
  /** źródła, których nie udało się wczytać (lista niepełna) */
  failed?: string[]
  mine: string[]
  staff: { id: string; name: string }[]
  companies: { id: string; name: string }[]
  covering: { id: string; name: string }[]
  substitutions: {
    id: string
    from_user_id: string
    to_user_id: string
    date_from: string
    date_to: string
    from_name: string
    to_name: string
    active: boolean
  }[]
}

const d = (x: string) => `${x.slice(8, 10)}.${x.slice(5, 7)}.${x.slice(0, 4)}`

const KIND_STYLE: Record<DayTaskKind, string> = {
  deadline: 'border-red-300 text-red-700',
  unpaid: 'border-orange-300 text-orange-700',
  manual: 'border-primary/40 text-primary',
  changes: 'border-orange-300 text-orange-700',
  review: 'border-emerald-300 text-emerald-700',
  missing: 'border-amber-300 text-amber-700',
  ksef: 'border-sky-300 text-sky-700',
  czuwanie: 'border-violet-300 text-violet-700',
}
const NONE = '__none__'

/**
 * Mój dzień: zadania na dziś ze wszystkich klientów i zadania dopisane ręcznie.
 * Osobny ekran /moj-dzien i (od 17.12.2026) część ekranu „Dziś” (/, embedded): wtedy bez dużego nagłówka,
 * a „Dodaj zadanie” i „Zastępstwo na urlop” są schowane pod przyciskami, żeby lista była od razu widoczna.
 */
export function MojDzienView({ embedded = false }: { embedded?: boolean }) {
  const router = useRouter()
  const { userCompanies, setActiveCompany } = useApp()
  const [data, setData] = useState<DayData | null>(null)
  const [loading, setLoading] = useState(false)
  const [onlyMine, setOnlyMine] = useState(false)
  const [kind, setKind] = useState<DayTaskKind | 'all'>('all')
  const [title, setTitle] = useState('')
  const [company, setCompany] = useState(NONE)
  const [due, setDue] = useState('')
  const [assignee, setAssignee] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [subTo, setSubTo] = useState('')
  const [subFrom, setSubFrom] = useState('')
  const [subUntil, setSubUntil] = useState('')
  const [showAdd, setShowAdd] = useState(!embedded)
  const [showSub, setShowSub] = useState(!embedded)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const r = await fetch('/api/office/moj-dzien', { cache: 'no-store' })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'Nie udało się wczytać zadań')
      setData(d)
      setOnlyMine(prev => prev || (d.mine?.length ?? 0) > 0)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => {
    load()
  }, [load])

  const mineSet = useMemo(() => new Set(data?.mine ?? []), [data])
  const visible = useMemo(() => {
    if (!data) return []
    return data.tasks.filter(t => {
      if (kind !== 'all' && t.kind !== kind) return false
      if (!onlyMine || !mineSet.size) return true
      if (t.kind === 'manual' || t.kind === 'review')
        return t.assignee_id === data.me || !t.company_id || mineSet.has(t.company_id)
      return !!t.company_id && mineSet.has(t.company_id)
    })
  }, [data, kind, onlyMine, mineSet])
  const kinds = useMemo(() => {
    const m = new Map<DayTaskKind, number>()
    for (const t of data?.tasks ?? []) m.set(t.kind, (m.get(t.kind) ?? 0) + 1)
    return [...m.entries()]
  }, [data])

  const open = (t: DayTask) => {
    if (t.company_id) {
      const c = userCompanies.find(x => x.id === t.company_id)
      if (c) setActiveCompany(c)
    }
    if (t.href) router.push(t.href)
  }

  const post = async (body: Record<string, unknown>, ok: string) => {
    setBusy(String(body.id ?? body.action))
    try {
      const r = await fetch('/api/office/moj-dzien', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || 'Nie udało się zapisać')
      toast.success(ok)
      await load()
      return true
    } catch (e) {
      toast.error((e as Error).message)
      return false
    } finally {
      setBusy(null)
    }
  }

  const add = async () => {
    if (!title.trim()) return
    const done = await post(
      {
        action: 'add',
        title: title.trim(),
        company_id: company === NONE ? null : company,
        due_date: due || null,
        assignee_id: assignee || null,
      },
      'Dodano zadanie',
    )
    if (done) {
      setTitle('')
      setDue('')
    }
  }

  const substitute = async () => {
    if (!subTo || !subFrom || !subUntil) return
    const ok = await post(
      { action: 'substitute', to_user_id: subTo, date_from: subFrom, date_to: subUntil },
      'Zastępstwo zapisane',
    )
    if (ok) {
      setSubFrom('')
      setSubUntil('')
    }
  }

  const today = data?.today ?? ''
  const others = (data?.staff ?? []).filter(s => s.id !== data?.me)
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          {embedded ? (
            <h2 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
              <CalendarCheck className="h-5 w-5 text-primary" /> Na dziś
            </h2>
          ) : (
            <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
              <CalendarCheck className="h-6 w-6 text-primary" /> Mój dzień
            </h1>
          )}
          <p className="text-sm text-muted-foreground">
            Co dziś trzeba zrobić u wszystkich klientów: terminy, płatności, nowe faktury, braki i zadania biura.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {embedded && (
            <>
              <Button variant="outline" size="sm" onClick={() => setShowAdd(v => !v)}>
                <Plus className="mr-1 h-4 w-4" /> Dodaj zadanie
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setShowSub(v => !v)}>
                Zastępstwo na urlop
              </Button>
            </>
          )}
          {(data?.mine.length ?? 0) > 0 && (
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={onlyMine} onCheckedChange={setOnlyMine} /> Tylko moi klienci
            </label>
          )}
          <Button variant="outline" size="icon" onClick={load} disabled={loading} title="Odśwież">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </Button>
        </div>
      </div>

      {!!data?.failed?.length && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200"
        >
          <span>
            Lista jest niepełna. Nie udało się wczytać: <span>{data.failed.join(', ')}</span>.
          </span>
          <Button variant="outline" size="sm" onClick={load} disabled={loading}>
            Odśwież
          </Button>
        </div>
      )}

      {showAdd && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Dodaj zadanie</CardTitle>
            <CardDescription>
              Np. „Zadzwonić w sprawie leasingu”. Zadanie widzi osoba, dla której je dodano.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-[1fr_200px_160px_180px_auto] sm:items-end">
            <div className="space-y-1">
              <Label htmlFor="task-title" className="text-xs">
                Zadanie
              </Label>
              <Input
                id="task-title"
                value={title}
                maxLength={300}
                onChange={e => setTitle(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && add()}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Firma</Label>
              <Select value={company} onValueChange={setCompany}>
                <SelectTrigger aria-label="Firma">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>bez firmy</SelectItem>
                  {(data?.companies ?? []).map(c => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="task-due" className="text-xs">
                Termin
              </Label>
              <Input id="task-due" type="date" value={due} onChange={e => setDue(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Dla kogo</Label>
              <Select value={assignee || data?.me || ''} onValueChange={setAssignee}>
                <SelectTrigger aria-label="Dla kogo">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {data?.me && !data.staff.some(s => s.id === data.me) && (
                    <SelectItem value={data.me}>dla mnie</SelectItem>
                  )}
                  {(data?.staff ?? []).map(s => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.id === data?.me ? `${s.name} (ja)` : s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Button onClick={add} disabled={!title.trim() || busy === 'add'}>
              <Plus className="mr-1 h-4 w-4" /> Dodaj
            </Button>
          </CardContent>
        </Card>
      )}

      {(data?.covering.length ?? 0) > 0 && (
        <div className="rounded-md border border-sky-300 bg-sky-50 p-3 text-sm text-sky-900 dark:bg-sky-950/30 dark:text-sky-200">
          Dziś zastępujesz: {data!.covering.map(c => c.name).join(', ')}. Ich klienci i zadania są na tej liście (także
          przy „Tylko moi klienci”).
        </div>
      )}

      {kinds.length > 1 && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant={kind === 'all' ? 'default' : 'outline'} onClick={() => setKind('all')}>
            Wszystko ({data?.tasks.length ?? 0})
          </Button>
          {kinds.map(([k, n]) => (
            <Button key={k} size="sm" variant={kind === k ? 'default' : 'outline'} onClick={() => setKind(k)}>
              {KIND_LABEL[k]} ({n})
            </Button>
          ))}
        </div>
      )}

      <Card>
        <CardContent className="p-0">
          {!data ? (
            <div className="p-6 text-sm text-muted-foreground">Wczytuję…</div>
          ) : visible.length === 0 ? (
            <div className="p-6 text-sm text-emerald-700">Na dziś nie ma nic do zrobienia. Dobra robota!</div>
          ) : (
            <ul className="divide-y">
              {visible.map(t => {
                const late = t.due && t.due < today
                return (
                  <li key={t.key} className="flex flex-wrap items-center gap-3 p-3">
                    {t.kind === 'manual' && t.task_id ? (
                      <Checkbox
                        aria-label="Zrobione"
                        disabled={busy === t.task_id}
                        onCheckedChange={() => post({ action: 'done', id: t.task_id }, 'Zrobione')}
                      />
                    ) : (
                      <span className="w-4" />
                    )}
                    <Badge variant="outline" className={KIND_STYLE[t.kind]}>
                      {KIND_LABEL[t.kind]}
                    </Badge>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm">
                        {t.company_name && <span className="font-medium">{t.company_name}: </span>}
                        {t.title}
                      </div>
                      {(t.detail || t.assignee_name) && (
                        <div className="text-xs text-muted-foreground">
                          {[t.detail, t.assignee_name && t.assignee_id !== data.me ? `dla: ${t.assignee_name}` : '']
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      )}
                    </div>
                    {t.due && (
                      <span className={`text-xs ${late ? 'font-medium text-red-600' : 'text-muted-foreground'}`}>
                        {dueLabel(t.due, today)}
                      </span>
                    )}
                    {t.href && (
                      <Button size="sm" variant="outline" onClick={() => open(t)}>
                        Otwórz <ArrowRight className="ml-1 h-4 w-4" />
                      </Button>
                    )}
                    {t.kind === 'manual' && t.task_id && (
                      <Button
                        size="icon"
                        variant="ghost"
                        title="Usuń zadanie"
                        disabled={busy === t.task_id}
                        onClick={() => post({ action: 'delete', id: t.task_id }, 'Usunięto zadanie')}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </CardContent>
      </Card>
      {showSub && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Zastępstwo na urlop</CardTitle>
            <CardDescription>
              Przekaż swoich klientów (ci, przy których jesteś opiekunem na Tablicy statusów) i swoje zadania innej
              osobie z biura na czas od–do. Po powrocie klienci wracają sami.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {others.length === 0 ? (
              <div className="text-sm text-muted-foreground">W biurze nie ma innej osoby, która mogłaby zastąpić.</div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-[1fr_160px_160px_auto] sm:items-end">
                <div className="space-y-1">
                  <Label className="text-xs">Przekaż moich klientów do</Label>
                  <Select value={subTo} onValueChange={setSubTo}>
                    <SelectTrigger aria-label="Przekaż moich klientów do">
                      <SelectValue placeholder="Wybierz osobę" />
                    </SelectTrigger>
                    <SelectContent>
                      {others.map(s => (
                        <SelectItem key={s.id} value={s.id}>
                          {s.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="sub-from" className="text-xs">
                    Od
                  </Label>
                  <Input id="sub-from" type="date" value={subFrom} onChange={e => setSubFrom(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="sub-to" className="text-xs">
                    Do
                  </Label>
                  <Input
                    id="sub-to"
                    type="date"
                    value={subUntil}
                    min={subFrom || undefined}
                    onChange={e => setSubUntil(e.target.value)}
                  />
                </div>
                <Button onClick={substitute} disabled={!subTo || !subFrom || !subUntil || busy === 'substitute'}>
                  Zapisz zastępstwo
                </Button>
              </div>
            )}
            {(data?.substitutions.length ?? 0) > 0 && (
              <ul className="divide-y rounded-md border text-sm">
                {data!.substitutions.map(s => (
                  <li key={s.id} className="flex flex-wrap items-center gap-2 p-2">
                    <span className="flex-1">
                      {s.from_user_id === data!.me ? `Zastępuje Cię: ${s.to_name}` : `Zastępujesz: ${s.from_name}`} ·{' '}
                      {d(s.date_from)} – {d(s.date_to)}
                      {s.active && (
                        <Badge className="ml-2" variant="outline">
                          trwa
                        </Badge>
                      )}
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy === s.id}
                      onClick={() => post({ action: 'cancel_substitution', id: s.id }, 'Zastępstwo odwołane')}
                    >
                      Odwołaj
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
