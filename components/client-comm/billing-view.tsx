'use client'

import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, Loader2, Wallet } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { CC_COUNTRY } from '@/lib/client-comm/country'
import { CB_T } from '@/lib/comm-billing/texts'

/** Ustawienia → Komunikacja z klientami → Saldo i pakiety (28E): saldo, pakiety, zużycie, doładowania, ostrzeżenia. */

type Rec = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any

const money = (v: unknown, cur: string) =>
  `${Number(v ?? 0).toLocaleString(CC_COUNTRY.locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur}`
const date = (v: string) => new Date(v).toLocaleDateString(CC_COUNTRY.locale, { timeZone: CC_COUNTRY.timeZone })
const nonce = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`

export function BillingView({ cid, canManage }: { cid: string; canManage: boolean }) {
  const [data, setData] = useState<Rec | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [amount, setAmount] = useState('')
  const [busy, setBusy] = useState(false)
  const load = useCallback(() => {
    fetch(`/api/client-comm/billing?company_id=${encodeURIComponent(cid)}`, { cache: 'no-store' })
      .then(async r => {
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(j.error ?? CB_T.err.generic)
        setData(j)
        setErr(null)
      })
      .catch(e => setErr((e as Error).message))
  }, [cid])
  useEffect(load, [load])

  const post = async (body: Rec) => {
    setBusy(true)
    const res = await fetch('/api/client-comm/billing', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ company_id: cid, ...body }),
    })
    const j = await res.json().catch(() => ({}))
    setBusy(false)
    if (!res.ok) return toast.error(j.error ?? CB_T.err.generic)
    toast.success(CB_T.done)
    load()
  }

  if (err) return <p className="text-sm text-destructive">{err}</p>
  if (!data) return <Loader2 className="h-5 w-5 animate-spin" />
  const cur = data.currency as string
  const w = data.wallet as Rec
  const plan = (data.plans as Rec[]).find(p => p.code === w.plan_code)
  return (
    <div className="space-y-4">
      {!data.enabled && (
        <p className="rounded-md border bg-muted/40 p-3 text-sm text-muted-foreground">{CB_T.disabled}</p>
      )}
      {w.blocked && (
        <p className="flex items-center gap-2 rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm">
          <AlertTriangle className="h-4 w-4" /> {CB_T.blocked} {w.blocked_reason ?? ''}
        </p>
      )}
      {data.low && (
        <p className="flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm dark:bg-amber-950/30">
          <AlertTriangle className="h-4 w-4 text-amber-700 dark:text-amber-400" /> {CB_T.lowWarn(money(w.balance, cur))}
        </p>
      )}
      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1">
              <Wallet className="h-4 w-4" /> {CB_T.balance}
            </CardDescription>
            <CardTitle className={`text-3xl ${Number(w.balance) < 0 ? 'text-destructive' : ''}`}>
              {money(w.balance, cur)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            {CB_T.plan}: <b>{plan?.name ?? CB_T.noPlan}</b>
            {plan?.description && <p className="mt-1 text-xs">{plan.description}</p>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>{CB_T.packagesTitle}</CardDescription>
            <CardTitle className="text-xl">
              {data.packageUsage.used} / {data.packageUsage.quantity}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {data.packageUsage.quantity > 0 ? (
              <>
                <div className="h-2 w-full rounded bg-muted">
                  <div
                    className="h-2 rounded bg-primary"
                    style={{ width: `${Math.min(100, (100 * data.packageUsage.used) / data.packageUsage.quantity)}%` }}
                  />
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {CB_T.packageUsage(data.packageUsage.used, data.packageUsage.quantity)}
                </p>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">{CB_T.noPackages}</p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>{CB_T.limits}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-1 text-xs text-muted-foreground">
            <p>
              {CB_T.dailyLimit}: {Number(w.daily_limit) > 0 ? money(w.daily_limit, cur) : CB_T.noLimit}
            </p>
            <p>
              {CB_T.monthlyLimit}: {Number(w.monthly_limit) > 0 ? money(w.monthly_limit, cur) : CB_T.noLimit}
            </p>
            <p>
              {CB_T.hourlyMessages}: {Number(w.hourly_messages) || CB_T.noLimit} · {CB_T.dailyMessages}:{' '}
              {Number(w.daily_messages) || CB_T.noLimit}
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">{CB_T.usageTitle(data.month)}</CardTitle>
        </CardHeader>
        <CardContent>
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground">
              <tr>
                <th />
                <th className="text-right">{CB_T.sent}</th>
                <th className="text-right">{CB_T.fromPackage}</th>
                <th className="text-right">{CB_T.manual}</th>
                <th className="text-right">{CB_T.cost}</th>
              </tr>
            </thead>
            <tbody>
              {(['whatsapp', 'sms'] as const).map(ch => (
                <tr key={ch} className="border-t">
                  <td>{CB_T.channel[ch]}</td>
                  <td className="text-right">{data.usage[ch].sent}</td>
                  <td className="text-right">{data.usage[ch].package}</td>
                  <td className="text-right">{data.usage[ch].manual}</td>
                  <td className="text-right">{money(data.usage[ch].cost, cur)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {canManage && (data.available as Rec[]).length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">{CB_T.buyTitle}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 md:grid-cols-3">
            {(data.available as Rec[]).map(p => (
              <div key={p.id} className="space-y-2 rounded-md border p-3 text-sm">
                <p className="font-medium">{p.name}</p>
                <p className="text-muted-foreground">
                  {CB_T.quantity(p.quantity, CB_T.channel[p.channel])} · {CB_T.validity(p.validity_days)}
                </p>
                <p className="text-lg font-semibold">{money(p.price, p.currency)}</p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    disabled={busy || Number(w.balance) < Number(p.price)}
                    onClick={() =>
                      confirm(CB_T.confirmBuy(p.name, money(p.price, p.currency))) &&
                      post({ action: 'buy', package_id: p.id, nonce: nonce() })
                    }
                  >
                    {CB_T.buyFromBalance}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => post({ action: 'request', kind: 'package', package_id: p.id })}
                  >
                    {CB_T.buyByTransfer}
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {canManage && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">{CB_T.topupTitle}</CardTitle>
            <CardDescription>{CB_T.topupInfo}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-2">
            <Input
              className="w-40"
              placeholder={`${CB_T.topupAmount} (${cur})`}
              value={amount}
              onChange={e => setAmount(e.target.value)}
            />
            <Button
              size="sm"
              disabled={busy || !amount}
              onClick={() => post({ action: 'request', kind: 'topup', amount }).then(() => setAmount(''))}
            >
              {CB_T.topupRequest}
            </Button>
          </CardContent>
        </Card>
      )}

      {(data.requests as Rec[]).length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">{CB_T.requestsTitle}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            {(data.requests as Rec[]).map(r => (
              <div key={r.id} className="flex flex-wrap items-center gap-2">
                <span>{date(r.created_at)}</span>
                <span>{r.kind === 'package' ? CB_T.kind.package_buy : CB_T.kind.topup}</span>
                <b>{money(r.amount, r.currency)}</b>
                <Badge variant={r.status === 'paid' ? 'default' : 'outline'}>
                  {CB_T.requestStatus[r.status] ?? r.status}
                </Badge>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {(data.packages as Rec[]).length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">{CB_T.packagesTitle}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            {(data.packages as Rec[]).map(p => (
              <div key={p.id} className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{p.name}</span>
                <span className="text-muted-foreground">
                  {p.used} / {p.quantity}
                </span>
                {p.expires_at && (
                  <span className="text-xs text-muted-foreground">
                    {CB_T.expires} {date(p.expires_at)}
                  </span>
                )}
                <Badge variant="outline">{CB_T.status[p.status] ?? p.status}</Badge>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">{CB_T.historyTitle}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-1 text-sm">
          {(data.history as Rec[]).length === 0 && <p className="text-muted-foreground">{CB_T.empty}</p>}
          {(data.history as Rec[]).map(h => (
            <div key={h.id} className="flex flex-wrap items-center gap-2 border-b py-1 last:border-0">
              <span className="w-24 text-muted-foreground">{date(h.created_at)}</span>
              <span className="flex-1">
                {CB_T.kind[h.kind] ?? h.kind}
                {h.meta?.name ? ` – ${h.meta.name}` : ''}
                {h.note ? ` (${h.note})` : ''}
              </span>
              <b className={Number(h.amount) < 0 ? 'text-destructive' : ''}>
                {Number(h.amount) === 0 && h.meta?.paid ? money(h.meta.paid, cur) : money(h.amount, cur)}
              </b>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  )
}
