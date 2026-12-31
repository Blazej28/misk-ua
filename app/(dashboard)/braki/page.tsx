'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Landmark,
  ListChecks,
  Loader2,
  Plus,
  Send,
  Trash2,
  Undo2,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useApp } from '@/lib/context'
import {
  itemFromBankTx,
  MISSING_KINDS,
  MISSING_STATUS_LABEL,
  missingLine,
  type MissingItem,
  type MissingKind,
} from '@/lib/braki/core'
import { shiftMonth } from '@/lib/czuwanie/core'
import { monthLabelPl } from '@/lib/ksef/booking-month'
import { todayInCountry } from '@/lib/today'

type BankTx = {
  id: string
  booking_date: string
  amount: number
  counterparty_name: string | null
  title: string | null
}

const prevMonth = () => shiftMonth(todayInCountry().slice(0, 7), -1)

/** Lista braków (Koszty → „Lista braków”, /braki): o co księgowa prosi klienta za miesiąc. */
export default function BrakiPage() {
  const { activeCompany } = useApp()
  const cid = activeCompany?.id
  const [month, setMonth] = useState(prevMonth)
  // Link z kroków zamknięcia miesiąca: /braki?month=RRRR-MM
  useEffect(() => {
    const m = new URLSearchParams(window.location.search).get('month')
    if (m && /^\d{4}-(0[1-9]|1[0-2])$/.test(m)) setMonth(m)
  }, [])
  const [items, setItems] = useState<MissingItem[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [ready, setReady] = useState(true)
  const [accountant, setAccountant] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [kind, setKind] = useState<MissingKind>('cost_invoice')
  const [desc, setDesc] = useState('')
  const [amount, setAmount] = useState('')
  const [bank, setBank] = useState<BankTx[] | null>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())

  const load = useCallback(async () => {
    if (!cid) return
    setFailed(false)
    const r = await fetch(`/api/braki?company_id=${encodeURIComponent(cid)}&month=${month}`).catch(() => null)
    const d = r?.ok ? await r.json().catch(() => null) : null
    if (!d) return setFailed(true)
    setItems(d.items ?? [])
    setReady(d.ready !== false)
    setAccountant(!!d.accountant)
  }, [cid, month])

  useEffect(() => {
    setItems(null)
    setBank(null)
    setPicked(new Set())
    void load()
  }, [load])

  const call = async (url: string, method: string, payload: Record<string, unknown>, id: string) => {
    if (!cid) return null
    setBusy(id)
    try {
      const r = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: cid, ...payload }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) {
        toast.error(d.error ?? 'Nie udało się')
        return null
      }
      return d
    } finally {
      setBusy(null)
    }
  }

  const add = async () => {
    if (!desc.trim()) return toast.error('Wpisz, czego brakuje')
    const d = await call(
      '/api/braki',
      'POST',
      { month, items: [{ kind, description: desc, amount: amount || null }] },
      'add',
    )
    if (!d) return
    setDesc('')
    setAmount('')
    await load()
  }

  const loadBank = async () => {
    if (!cid) return
    setBusy('bank')
    try {
      const r = await fetch(`/api/invoicing/bank/transactions?company_id=${encodeURIComponent(cid)}&status=uncovered`)
      const d = await r.json().catch(() => ({}))
      if (!r.ok) {
        toast.error(d.error ?? 'Nie udało się wczytać banku')
        return
      }
      const taken = new Set((items ?? []).map(i => i.bank_tx_id).filter(Boolean))
      setBank(
        ((d.transactions ?? []) as BankTx[]).filter(t => t.booking_date?.slice(0, 7) === month && !taken.has(t.id)),
      )
    } finally {
      setBusy(null)
    }
  }

  const addFromBank = async () => {
    const txs = (bank ?? []).filter(t => picked.has(t.id))
    if (!txs.length) return
    const d = await call('/api/braki', 'POST', { month, items: txs.map(itemFromBankTx) }, 'bank-add')
    if (!d) return
    toast.success(`Dodano do listy: ${d.added}`)
    setBank(null)
    setPicked(new Set())
    await load()
  }

  const setStatus = async (i: MissingItem, status: MissingItem['status']) => {
    const d = await call('/api/braki', 'PATCH', { id: i.id, status }, i.id)
    if (d) await load()
  }

  const send = async () => {
    const d = await call('/api/braki/send', 'POST', { month }, 'send')
    if (!d) return
    toast.success(`Lista (${d.count}) wysłana do klienta w Wiadomościach${d.emails ? ' i e-mailem' : ''}`)
    await load()
  }

  const open = useMemo(() => (items ?? []).filter(i => i.status === 'open'), [items])
  const done = useMemo(() => (items ?? []).filter(i => i.status !== 'open'), [items])
  const label = monthLabelPl(`${month}-01`)

  if (!activeCompany)
    return <p className="py-10 text-center text-muted-foreground">Wybierz firmę, aby zobaczyć listę braków.</p>

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="flex items-center gap-2 text-2xl font-semibold">
          <ListChecks className="h-6 w-6 text-primary" /> Lista braków
        </h1>
        <span className="ml-auto flex items-center gap-1 rounded-lg border px-1 py-0.5 text-sm">
          <Button
            aria-label="Poprzedni"
            size="icon"
            variant="ghost"
            className="h-7 w-7"
            onClick={() => setMonth(m => shiftMonth(m, -1))}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="min-w-[8rem] text-center font-medium">{label}</span>
          <Button
            aria-label="Następny"
            size="icon"
            variant="ghost"
            className="h-7 w-7"
            onClick={() => setMonth(m => shiftMonth(m, 1))}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </span>
      </div>

      {!ready && (
        <Card className="border-amber-400/60">
          <CardContent className="p-4 text-sm">
            Lista braków uruchomi się po aktualizacji bazy (skrypt 347).
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Czego brakuje za {label}</CardTitle>
          <CardDescription>
            Klient widzi otwarte pozycje na Panelu klienta i może odpowiedzieć „Nie mam / nie dotyczy”. „Wyślij listę
            braków do klienta” wysyła je w Wiadomościach i e-mailem.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {failed && (
            <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-destructive">
              Nie udało się wczytać listy
              <Button size="sm" variant="outline" onClick={() => void load()}>
                Spróbuj ponownie
              </Button>
            </div>
          )}
          {failed && items === null ? null : items === null ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Wczytuję…
            </p>
          ) : open.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nic nie brakuje – albo lista jeszcze pusta.</p>
          ) : (
            <ul className="divide-y rounded-lg border">
              {open.map(i => (
                <li key={i.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
                  <span className="min-w-0 flex-1">{missingLine(i)}</span>
                  {i.sent_at && (
                    <Badge variant="outline" className="text-xs">
                      wysłane {i.sent_at.slice(8, 10)}.{i.sent_at.slice(5, 7)}
                    </Badge>
                  )}
                  {accountant && (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs"
                        disabled={busy === i.id}
                        onClick={() => setStatus(i, 'delivered')}
                      >
                        <CheckCircle2 className="mr-1 h-3.5 w-3.5" /> Dostarczone
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7"
                        title="Usuń z listy"
                        disabled={busy === i.id}
                        onClick={() => setStatus(i, 'cancelled')}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}

          {accountant && (
            <div className="flex flex-wrap items-end gap-2 rounded-lg border border-dashed p-3">
              <Select value={kind} onValueChange={v => setKind(v as MissingKind)}>
                <SelectTrigger className="w-56">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MISSING_KINDS.map(k => (
                    <SelectItem key={k.value} value={k.value}>
                      {k.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Input
                className="min-w-[14rem] flex-1"
                placeholder="Czego brakuje, np. faktura za paliwo z 12.11"
                value={desc}
                onChange={e => setDesc(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && add()}
              />
              <Input
                className="w-32"
                placeholder="Kwota (opcj.)"
                inputMode="decimal"
                value={amount}
                onChange={e => setAmount(e.target.value)}
              />
              <Button onClick={add} disabled={busy === 'add'}>
                <Plus className="mr-1 h-4 w-4" /> Dodaj brakujący dokument
              </Button>
            </div>
          )}

          {accountant && (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={loadBank} disabled={busy === 'bank'}>
                {busy === 'bank' ? (
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                ) : (
                  <Landmark className="mr-1.5 h-4 w-4" />
                )}
                Dodaj z banku (bez pokrycia)
              </Button>
              <Button onClick={send} disabled={!open.length || busy === 'send'}>
                {busy === 'send' ? (
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                ) : (
                  <Send className="mr-1.5 h-4 w-4" />
                )}
                Wyślij listę braków do klienta
              </Button>
            </div>
          )}

          {bank && (
            <div className="space-y-2 rounded-lg border p-3">
              <p className="text-sm font-medium">Operacje bez faktury w {label}</p>
              {bank.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Brak operacji bez pokrycia w tym miesiącu (albo wyciągi nie są wgrane lub udostępnione).
                </p>
              ) : (
                <>
                  <ul className="max-h-80 divide-y overflow-y-auto">
                    {bank.map(t => (
                      <li key={t.id} className="flex items-center gap-2 py-1.5 text-sm">
                        <Checkbox
                          checked={picked.has(t.id)}
                          onCheckedChange={v =>
                            setPicked(prev => {
                              const n = new Set(prev)
                              if (v) n.add(t.id)
                              else n.delete(t.id)
                              return n
                            })
                          }
                        />
                        <span className="w-20 shrink-0 tabular-nums text-muted-foreground">
                          {t.booking_date.slice(8, 10)}.{t.booking_date.slice(5, 7)}
                        </span>
                        <span className="min-w-0 flex-1 truncate" title={t.title ?? ''}>
                          {t.counterparty_name || '—'} · {t.title || ''}
                        </span>
                        <span
                          className={`shrink-0 tabular-nums ${t.amount < 0 ? 'text-red-600' : 'text-emerald-700 dark:text-emerald-400'}`}
                        >
                          {Number(t.amount).toFixed(2).replace('.', ',')}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <div className="flex gap-2">
                    <Button size="sm" variant="ghost" onClick={() => setPicked(new Set(bank.map(t => t.id)))}>
                      Zaznacz wszystkie
                    </Button>
                    <Button size="sm" onClick={addFromBank} disabled={!picked.size || busy === 'bank-add'}>
                      Dodaj zaznaczone do listy ({picked.size})
                    </Button>
                  </div>
                </>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {done.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Załatwione</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-y text-sm">
              {done.map(i => (
                <li key={i.id} className="flex flex-wrap items-center gap-2 py-1.5">
                  <span className="min-w-0 flex-1 text-muted-foreground">{missingLine(i)}</span>
                  <Badge variant={i.status === 'delivered' ? 'secondary' : 'outline'} className="text-xs">
                    {MISSING_STATUS_LABEL[i.status]}
                  </Badge>
                  {i.client_note && <span className="w-full pl-1 text-xs italic">Klient: „{i.client_note}”</span>}
                  {accountant && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 text-xs"
                      disabled={busy === i.id}
                      onClick={() => setStatus(i, 'open')}
                    >
                      <Undo2 className="mr-1 h-3.5 w-3.5" /> Przywróć
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
