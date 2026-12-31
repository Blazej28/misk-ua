'use client'

import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, Loader2, PackageX } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { api } from '@/lib/http/client'
import { cn } from '@/lib/utils'
import { WL_T } from '@/lib/warehouse/losses-texts'
import type { ExpiringRow, LossRow } from '@/lib/warehouse/losses'
import { todayInCountry } from '@/lib/today'

const num = (n: number) => n.toLocaleString(WL_T.locale, { maximumFractionDigits: 3 })
const money = (n: number) => n.toLocaleString(WL_T.locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const monthRange = (m: string) => {
  const [y, mo] = m.split('-').map(Number)
  const last = new Date(Date.UTC(y, mo, 0)).getUTCDate()
  return { from: `${m}-01`, to: `${m}-${String(last).padStart(2, '0')}` }
}

/** Magazyn: kończące się terminy ważności (z „Spisz jako przeterminowany”) i zwroty / straty w miesiącu. */
export function WarehouseLossesPanel({ companyId, onChanged }: { companyId: string; onChanged?: () => void }) {
  const [month, setMonth] = useState(() => todayInCountry().slice(0, 7))
  const [expiring, setExpiring] = useState<ExpiringRow[] | null>(null)
  const [losses, setLosses] = useState<LossRow[] | null>(null)
  const [missing, setMissing] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { from, to } = monthRange(month)
    const base = `/api/invoicing/warehouse?company_id=${encodeURIComponent(companyId)}`
    try {
      const [e, l] = await Promise.all([
        api<{ rows: ExpiringRow[]; missing?: boolean }>(`${base}&view=expiring&days=30`),
        api<{ rows: LossRow[]; missing?: boolean }>(`${base}&view=losses&from=${from}&to=${to}`),
      ])
      setMissing(!!(e.missing || l.missing))
      setExpiring(e.rows)
      setLosses(l.rows)
    } catch {
      setExpiring([])
      setLosses([])
    }
  }, [companyId, month])
  useEffect(() => {
    void load()
  }, [load])

  if (missing) return null
  const total = (losses ?? []).reduce((s, r) => s + (r.value ?? 0), 0)

  const writeOff = async (r: ExpiringRow) => {
    if (!window.confirm(WL_T.writeOffConfirm(r.item_name, `${num(r.qty)} ${r.unit}`))) return
    setBusy(r.moveId)
    try {
      await api('/api/invoicing/warehouse', {
        method: 'POST',
        body: JSON.stringify({
          company_id: companyId,
          action: 'issue',
          item_id: r.itemId,
          qty: r.qty,
          loss_reason: 'expired',
          note: `${WL_T.expiry}: ${r.expiry}`,
        }),
      })
      toast.success(WL_T.savedLoss)
      await load()
      onChanged?.()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <Card>
        <CardContent className="space-y-2 p-4">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <AlertTriangle className="h-4 w-4 text-amber-700 dark:text-amber-400" /> {WL_T.panelExpiring}
          </div>
          {expiring === null ? (
            <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
          ) : expiring.length === 0 ? (
            <p className="text-sm text-muted-foreground">{WL_T.panelExpiringEmpty}</p>
          ) : (
            <div className="divide-y text-sm">
              {expiring.slice(0, 30).map(r => (
                <div key={r.moveId} className="flex items-center justify-between gap-2 py-1.5">
                  <div className="min-w-0">
                    <div className="truncate font-medium">{r.item_name}</div>
                    <div className={cn('text-xs', r.daysLeft < 0 ? 'text-red-600' : 'text-muted-foreground')}>
                      {num(r.qty)} {r.unit} · {r.expiry} ·{' '}
                      {r.daysLeft < 0 ? WL_T.expiredAgo(r.daysLeft) : WL_T.expiresIn(r.daysLeft)}
                    </div>
                  </div>
                  <Button size="sm" variant="outline" disabled={!!busy} onClick={() => writeOff(r)}>
                    {busy === r.moveId && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                    {WL_T.writeOff}
                  </Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardContent className="space-y-2 p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <PackageX className="h-4 w-4 text-red-600" /> {WL_T.panelLosses}
            </div>
            <Input
              type="month"
              aria-label={WL_T.month}
              className="h-8 w-40"
              value={month}
              onChange={e => e.target.value && setMonth(e.target.value)}
            />
          </div>
          {losses === null ? (
            <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
          ) : losses.length === 0 ? (
            <p className="text-sm text-muted-foreground">{WL_T.panelLossesEmpty}</p>
          ) : (
            <>
              <div className="divide-y text-sm">
                {losses.map(r => (
                  <div key={r.id} className="flex items-start justify-between gap-2 py-1.5">
                    <div className="min-w-0">
                      <div className="truncate font-medium">{r.item_name}</div>
                      <div className="text-xs text-muted-foreground">
                        {WL_T.short[r.reason] ?? r.reason} · {num(r.qty)} {r.unit} · {r.move_date}
                        {r.target ? ` · ${r.target}` : ''}
                        {r.note ? ` · ${r.note}` : ''}
                      </div>
                    </div>
                    <div className="shrink-0 tabular-nums">
                      {r.value == null ? '–' : `${money(r.value)} ${WL_T.currency}`}
                    </div>
                  </div>
                ))}
              </div>
              <div className="flex justify-between border-t pt-2 text-sm font-semibold">
                <span>{WL_T.total}</span>
                <span className="tabular-nums">
                  {money(total)} {WL_T.currency}
                </span>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
