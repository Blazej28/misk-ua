'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { newRequestKey } from '@/lib/http/request-key'
import Link from 'next/link'
import { AlertTriangle, Banknote, History, Loader2, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { api } from '@/lib/http/client'
import { InfoTip } from '@/components/personal/info-tip'
import { BankPageTabs } from '@/components/nav/page-tabs'
import { CASH_LOCALE, CASH_T as T } from '@/lib/cash/cash-texts'
import type { CashMove } from '@/lib/cash/cash-core'
import type { CashHistoryItem } from '@/lib/cash/cash-store'
import { todayInCountry } from '@/lib/today'

interface CashData {
  balance: number
  currency: string
  opening: { id: string; date: string; amount: number } | null
  totals: { in: number; out: number }
  moves: (CashMove & { running: number | null })[]
  beforeOpening: number
  lastDate: string | null
  suggestions: { id: string; date: string; amount: number; title: string | null; counterparty: string | null }[]
  otherCurrency: number
  history: CashHistoryItem[]
}

type Filter = 'all' | 'in' | 'out' | 'excluded'
const today = () => todayInCountry()

export default function CashPage() {
  const { activeCompany } = useApp()
  const cid = activeCompany?.id
  const [data, setData] = useState<CashData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [filter, setFilter] = useState<Filter>('all')
  const [limit, setLimit] = useState(100)
  const [opening, setOpening] = useState({ date: '', amount: '' })
  const [form, setForm] = useState({
    kind: 'count' as 'count' | 'in' | 'out',
    date: today(),
    amount: '',
    description: '',
  })

  const money = useCallback(
    (v: number) =>
      `${v.toLocaleString(CASH_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${data?.currency ?? ''}`.trim(),
    [data?.currency],
  )
  const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(CASH_LOCALE)
  const stamp = (iso: string) =>
    new Date(iso).toLocaleString(CASH_LOCALE, {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })

  const load = useCallback(async () => {
    if (!cid) return
    setError(null)
    try {
      const d = await api<CashData>(`/api/invoicing/cash?company_id=${encodeURIComponent(cid)}`)
      setData(d)
      setOpening({ date: d.opening?.date ?? today(), amount: d.opening ? String(d.opening.amount) : '' })
    } catch (e) {
      setError((e as Error).message)
    }
  }, [cid])

  useEffect(() => {
    setData(null)
    void load()
  }, [load])

  const run = async (key: string, fn: () => Promise<unknown>, msg = T.saved) => {
    setBusy(key)
    try {
      await fn()
      toast.success(msg)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }
  // Ten sam klucz przy ponowieniu: ruch zapisze się raz
  const addKey = useRef(newRequestKey())
  const post = (body: Record<string, unknown>) =>
    api('/api/invoicing/cash', { method: 'POST', body: JSON.stringify({ company_id: cid, ...body }) })
  const del = (q: string) =>
    api(`/api/invoicing/cash?company_id=${encodeURIComponent(cid ?? '')}&${q}`, { method: 'DELETE' })

  const toggle = (m: CashMove) => {
    if (!m.ref_type || !m.ref_id) return
    if (m.excluded) return run(m.key, () => del(`ref_type=${m.ref_type}&ref_id=${m.ref_id}`))
    // operacja z wyciągu dołączona ręcznie: „Nie licz” zdejmuje dołączenie
    if (m.source === 'bank' && m.entry_id) return run(m.key, () => del(`id=${m.entry_id}`), T.removed)
    return run(m.key, () => post({ kind: 'exclude', ref_type: m.ref_type, ref_id: m.ref_id }))
  }

  const shown = useMemo(() => {
    const all = data?.moves ?? []
    return all.filter(m =>
      filter === 'excluded'
        ? m.excluded
        : filter === 'in'
          ? !m.excluded && m.amount >= 0 && m.source !== 'opening'
          : filter === 'out'
            ? !m.excluded && m.amount < 0
            : true,
    )
  }, [data, filter])

  if (!activeCompany) return <div className="p-6 text-muted-foreground">{T.pickCompany}</div>

  return (
    <div className="space-y-6 p-4 md:p-6">
      <BankPageTabs />
      <h1 className="text-2xl font-semibold">
        {T.title} <InfoTip icon="help">{T.help}</InfoTip>
      </h1>

      {error && (
        <p className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>
      )}
      {!data && !error && (
        <div className="flex justify-center p-8">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      )}

      {data && (
        <>
          <div className="grid gap-4 md:grid-cols-3">
            <Card className="md:col-span-1">
              <CardContent className="space-y-1 p-4">
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Banknote className="h-4 w-4" /> {T.balance}
                  {data.lastDate && (
                    <span>
                      {T.asOf} {day(data.lastDate)}
                    </span>
                  )}
                </div>
                <div className={`text-3xl font-semibold tabular-nums ${data.balance < 0 ? 'text-destructive' : ''}`}>
                  {money(data.balance)}
                </div>
                <div className="flex flex-wrap gap-x-4 text-sm text-muted-foreground">
                  <span>
                    {T.totalIn}: <span className="tabular-nums text-foreground">{money(data.totals.in)}</span>
                  </span>
                  <span>
                    {T.totalOut}: <span className="tabular-nums text-foreground">{money(data.totals.out)}</span>
                  </span>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">
                  {T.opening} <InfoTip>{T.openingHelp}</InfoTip>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {!data.opening && <p className="text-xs text-muted-foreground">{T.openingNone}</p>}
                <div className="flex flex-wrap items-end gap-2">
                  <div className="space-y-1">
                    <Label className="text-xs">{T.date}</Label>
                    <Input
                      aria-label={T.date}
                      type="date"
                      value={opening.date}
                      onChange={e => setOpening(o => ({ ...o, date: e.target.value }))}
                      className="w-40"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">{T.amount}</Label>
                    <Input
                      aria-label={T.amount}
                      inputMode="decimal"
                      value={opening.amount}
                      onChange={e => setOpening(o => ({ ...o, amount: e.target.value }))}
                      className="w-32"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    disabled={busy === 'opening'}
                    onClick={() =>
                      run('opening', () =>
                        post({ kind: 'opening', entry_date: opening.date, amount: opening.amount || '0' }),
                      )
                    }
                  >
                    {T.openingSave}
                  </Button>
                  {data.opening && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy === 'opening-del'}
                      onClick={() => run('opening-del', () => del(`id=${data.opening!.id}`), T.removed)}
                    >
                      {T.openingRemove}
                    </Button>
                  )}
                </div>
                {data.beforeOpening > 0 && (
                  <p className="text-xs text-muted-foreground">{T.beforeOpening(data.beforeOpening)}</p>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">{T.addTitle}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                <div className="flex flex-wrap gap-1.5">
                  {(['count', 'in', 'out'] as const).map(k => (
                    <Button
                      key={k}
                      size="sm"
                      variant={form.kind === k ? 'default' : 'outline'}
                      onClick={() => setForm(f => ({ ...f, kind: k }))}
                    >
                      {k === 'count' ? T.addCount : k === 'in' ? T.addIn : T.addOut}
                    </Button>
                  ))}
                </div>
                {form.kind === 'count' && <p className="text-xs text-muted-foreground">{T.countHelp}</p>}
                <div className="flex flex-wrap items-end gap-2">
                  <div className="space-y-1">
                    <Label className="text-xs">{T.date}</Label>
                    <Input
                      aria-label={T.date}
                      type="date"
                      value={form.date}
                      onChange={e => setForm(f => ({ ...f, date: e.target.value }))}
                      className="w-40"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">{form.kind === 'count' ? T.countAmount : T.amount}</Label>
                    <Input
                      aria-label={form.kind === 'count' ? T.countAmount : T.amount}
                      inputMode="decimal"
                      value={form.amount}
                      onChange={e => setForm(f => ({ ...f, amount: e.target.value }))}
                      className="w-40"
                    />
                  </div>
                </div>
                <Input
                  placeholder={T.descriptionPh}
                  aria-label={T.description}
                  value={form.description}
                  onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
                />
                <Button
                  size="sm"
                  disabled={busy === 'add'}
                  onClick={() =>
                    run('add', async () => {
                      const r = (await post({
                        kind: form.kind,
                        entry_date: form.date,
                        amount: form.amount,
                        description: form.description,
                        request_key: addKey.current,
                      })) as { diff?: number }
                      addKey.current = newRequestKey()
                      if (r?.diff === 0) toast.info(T.countSame)
                      setForm(f => ({ ...f, amount: '', description: '' }))
                    })
                  }
                >
                  <Plus className="mr-1 h-4 w-4" /> {T.add}
                </Button>
              </CardContent>
            </Card>
          </div>

          {data.balance < 0 && (
            <p className="flex gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" /> {T.negative}
            </p>
          )}
          {data.otherCurrency > 0 && (
            <p className="text-xs text-muted-foreground">{T.otherCurrency(data.otherCurrency)}</p>
          )}

          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center gap-2 pb-2">
              <CardTitle className="text-base">{T.movesTitle}</CardTitle>
              <div className="ml-auto flex flex-wrap gap-1.5">
                {(
                  [
                    ['all', T.filterAll],
                    ['in', T.filterIn],
                    ['out', T.filterOut],
                    ['excluded', T.filterExcluded],
                  ] as [Filter, string][]
                ).map(([k, l]) => (
                  <Button key={k} size="sm" variant={filter === k ? 'default' : 'outline'} onClick={() => setFilter(k)}>
                    {l}
                  </Button>
                ))}
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {shown.length === 0 ? (
                <p className="p-4 text-sm text-muted-foreground">{T.empty}</p>
              ) : (
                <div className="divide-y">
                  {shown.slice(0, limit).map(m => (
                    <div
                      key={m.key}
                      className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-sm ${m.excluded ? 'opacity-60' : ''}`}
                    >
                      <span className="w-24 shrink-0 tabular-nums text-muted-foreground">{day(m.date)}</span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {m.href ? (
                            <Link href={m.href} className="font-medium hover:underline">
                              {m.label}
                            </Link>
                          ) : (
                            <span className="font-medium">{m.label}</span>
                          )}
                          <Badge variant="secondary" className="text-[11px]">
                            {T.source[m.source]}
                          </Badge>
                          {m.excluded && <Badge variant="outline">{T.excludedBadge}</Badge>}
                        </div>
                        {m.counterparty && (
                          <div className="truncate text-xs text-muted-foreground">{m.counterparty}</div>
                        )}
                      </div>
                      <span
                        className={`w-32 text-right font-semibold tabular-nums ${m.amount < 0 ? 'text-destructive' : 'text-emerald-700 dark:text-emerald-400'}`}
                      >
                        {m.amount > 0 && m.source !== 'opening' ? '+' : ''}
                        {money(m.amount)}
                      </span>
                      <span
                        className="hidden w-32 text-right tabular-nums text-muted-foreground sm:inline"
                        title={T.colRunning}
                      >
                        {m.running == null ? '' : money(m.running)}
                      </span>
                      <span className="w-20 text-right">
                        {m.source === 'manual' && m.entry_id ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={busy === m.key}
                            onClick={() =>
                              window.confirm(T.confirmRemove) && run(m.key, () => del(`id=${m.entry_id}`), T.removed)
                            }
                            aria-label={T.remove}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        ) : m.ref_type && m.ref_id ? (
                          <Button size="sm" variant="ghost" disabled={busy === m.key} onClick={() => toggle(m)}>
                            {m.excluded ? T.include : T.exclude}
                          </Button>
                        ) : null}
                      </span>
                    </div>
                  ))}
                  {shown.length > limit && (
                    <div className="p-3 text-center">
                      <Button size="sm" variant="outline" onClick={() => setLimit(l => l + 200)}>
                        {T.more(shown.length - limit)}
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <History className="h-4 w-4" /> {T.historyTitle} <InfoTip>{T.historyHelp}</InfoTip>
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {(data.history ?? []).length === 0 ? (
                <p className="p-4 text-sm text-muted-foreground">{T.historyEmpty}</p>
              ) : (
                <div className="divide-y">
                  {data.history.map(h => (
                    <div
                      key={h.id}
                      className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-sm ${h.deleted_at ? 'opacity-60' : ''}`}
                    >
                      <span className="w-36 shrink-0 tabular-nums text-muted-foreground">{stamp(h.created_at)}</span>
                      <div className="min-w-0 flex-1">
                        <div className={h.deleted_at ? 'line-through' : ''}>
                          <span className="font-medium">{T.historyKind[h.kind] ?? h.kind}</span>
                          {h.ref_label && <span> – {h.ref_label}</span>}
                          {h.description && <span className="text-muted-foreground"> · {h.description}</span>}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {T.historyBy(h.created_by_name)}
                          {(h.kind === 'in' || h.kind === 'out' || h.kind === 'opening') && (
                            <>
                              {' '}
                              · {T.date.toLowerCase()} {day(h.entry_date)}
                            </>
                          )}
                          {h.deleted_at && <> · {T.historyDeleted(stamp(h.deleted_at), h.deleted_by_name)}</>}
                        </div>
                      </div>
                      {(h.kind === 'in' || h.kind === 'out' || h.kind === 'opening') && (
                        <span
                          className={`w-32 text-right font-semibold tabular-nums ${h.kind === 'out' ? 'text-destructive' : ''}`}
                        >
                          {h.kind === 'out' ? '−' : h.kind === 'in' ? '+' : ''}
                          {money(h.amount)}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {data.suggestions.length > 0 && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">
                  {T.suggestTitle} <InfoTip>{T.suggestHelp}</InfoTip>
                </CardTitle>
              </CardHeader>
              <CardContent className="divide-y p-0">
                {data.suggestions.map(s => (
                  <div key={s.id} className="flex flex-wrap items-center gap-3 px-4 py-2 text-sm">
                    <span className="w-24 shrink-0 tabular-nums text-muted-foreground">{day(s.date)}</span>
                    <span className="min-w-0 flex-1 truncate">
                      {[s.title, s.counterparty].filter(Boolean).join(' · ')}
                    </span>
                    <span className="w-32 text-right tabular-nums">{money(s.amount)}</span>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy === s.id}
                      onClick={() => run(s.id, () => post({ kind: 'include', ref_type: 'bank_tx', ref_id: s.id }))}
                    >
                      {T.suggestAdd}
                    </Button>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  )
}
