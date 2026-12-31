'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, CheckCircle2, Loader2, PackageCheck, RefreshCw, Unlink, Wand2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { api } from '@/lib/http/client'
import { WZ_LOCALE, WZ_T as T } from '@/lib/purchases/wz-texts'
import type { WzCheck, WzIssue, WzSuggestion } from '@/lib/purchases/wz-core'

const money = (n: number | null) =>
  n == null ? '—' : Number(n).toLocaleString(WZ_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })

function issueText(i: WzIssue) {
  const n = i.name ?? ''
  switch (i.code) {
    case 'qty':
      return T.issue.qty(n, i.invoice ?? null, i.wz ?? null)
    case 'value':
      return T.issue.value(n, i.invoice ?? null, i.wz ?? null)
    case 'missing_on_invoice':
      return T.issue.missing_on_invoice(n)
    case 'not_on_wz':
      return T.issue.not_on_wz(n)
    case 'supplier_nip':
      return T.issue.supplier_nip(n)
    case 'supplier_name':
      return T.issue.supplier_name(n)
    case 'total':
      return T.issue.total(i.invoice ?? null, i.wz ?? null)
  }
}

interface PanelData {
  numbers: string[]
  missing: string[]
  applied_at: string | null
  suggestions?: WzSuggestion[]
  check?: WzCheck | null
  status?: 'proposed' | 'approved' | null
  approved_at?: string | null
  notes: {
    id: string
    number: string
    issue_date: string | null
    supplier_name: string | null
    lines: {
      line_no: number
      name: string
      quantity: number | null
      unit: string | null
      project: { id: string; name: string } | null
    }[]
  }[]
}

/**
 * Faktura zakupowa: WZ, na podstawie których ją wystawiono (numery z faktury i powiązane WZ z projektami),
 * ręczne powiązanie WZ po numerze i przycisk „Przypisz projekty z WZ”.
 */
export function PurchaseWzPanel({ invoiceId, onApplied }: { invoiceId: string; onApplied?: () => void }) {
  const [data, setData] = useState<PanelData | null>(null)
  const [number, setNumber] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => {
    api<PanelData>(`/api/ksef/inbox/${invoiceId}/wz`)
      .then(setData)
      .catch(() => setData(null))
  }, [invoiceId])
  useEffect(load, [load])

  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    try {
      await fn()
      load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const link = () =>
    run(async () => {
      if (!number.trim()) throw new Error(T.errNumber)
      await api(`/api/ksef/inbox/${invoiceId}/wz`, { method: 'POST', body: JSON.stringify({ action: 'link', number }) })
      setNumber('')
      toast.success(T.panelLinked)
      onApplied?.()
    })
  const apply = () => {
    if (!window.confirm(T.panelApplyConfirm)) return
    return run(async () => {
      const r = await api<{ assigned: number; total: number }>(`/api/ksef/inbox/${invoiceId}/wz`, {
        method: 'POST',
        body: JSON.stringify({ action: 'apply' }),
      })
      toast.success(T.panelApplied(r.assigned, r.total))
      onApplied?.()
    })
  }
  const linkIds = (noteIds: string[]) =>
    run(async () => {
      await api(`/api/ksef/inbox/${invoiceId}/wz`, {
        method: 'POST',
        body: JSON.stringify({ action: 'link', noteIds }),
      })
      toast.success(T.panelLinked)
      onApplied?.()
    })
  const recheck = () =>
    run(async () => {
      await api(`/api/ksef/inbox/${invoiceId}/wz`, { method: 'POST', body: JSON.stringify({ action: 'recheck' }) })
    })
  const approve = () => {
    if (data?.check && !data.check.ok && !window.confirm(T.approveConfirmIssues)) return
    return run(async () => {
      await api(`/api/ksef/inbox/${invoiceId}/wz`, { method: 'POST', body: JSON.stringify({ action: 'approve' }) })
      toast.success(T.approved)
    })
  }
  const unlink = (noteId: string) =>
    run(async () => {
      await api(`/api/ksef/inbox/${invoiceId}/wz?noteId=${noteId}`, { method: 'DELETE' })
    })

  if (!data) return null

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <PackageCheck className="h-4 w-4" /> {T.panelTitle}
          {data.applied_at && <Badge variant="secondary">{T.panelAppliedAt}</Badge>}
          {data.status === 'approved' && <Badge variant="secondary">{T.statusApproved}</Badge>}
          {data.status === 'proposed' && <Badge>{T.statusProposed}</Badge>}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {data.numbers.length ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-muted-foreground">{T.panelNumbers}:</span>
            {data.numbers.map(n => (
              <Badge
                key={n}
                variant={data.missing.includes(n) ? 'outline' : 'secondary'}
                title={data.missing.includes(n) ? `${T.panelMissing} ${n}` : undefined}
              >
                {n}
              </Badge>
            ))}
          </div>
        ) : (
          <p className="text-muted-foreground">{T.panelNoNumbers}</p>
        )}
        {data.missing.length > 0 && (
          <p className="text-xs text-amber-700 dark:text-amber-400">
            {T.panelMissing}: {data.missing.join(', ')}
          </p>
        )}

        {data.notes.map(n => (
          <div key={n.id} className="rounded-md border">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/30 px-2 py-1.5">
              <span className="font-medium">
                {n.number} {n.issue_date ? `· ${n.issue_date}` : ''} {n.supplier_name ? `· ${n.supplier_name}` : ''}
              </span>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 px-2 text-xs"
                disabled={busy}
                onClick={() => void unlink(n.id)}
              >
                <Unlink className="mr-1 h-3.5 w-3.5" /> {T.panelUnlink}
              </Button>
            </div>
            <div className="divide-y">
              {n.lines
                .sort((a, b) => a.line_no - b.line_no)
                .map(l => (
                  <div key={l.line_no} className="flex flex-wrap justify-between gap-2 px-2 py-1">
                    <span>
                      {l.name}
                      {l.quantity != null && (
                        <span className="text-muted-foreground">
                          {' '}
                          · {l.quantity} {l.unit ?? ''}
                        </span>
                      )}
                    </span>
                    <span className={l.project ? 'font-medium' : 'text-muted-foreground'}>
                      {l.project?.name ?? T.noProject}
                    </span>
                  </div>
                ))}
            </div>
          </div>
        ))}

        {data.check && data.notes.length > 0 && (
          <div className="space-y-2 rounded-md border p-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span
                className={`flex items-center gap-1.5 font-medium ${data.check.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}
              >
                {data.check.ok ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
                {data.check.ok ? T.cmpOk : T.cmpIssues}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-xs"
                  disabled={busy}
                  onClick={() => void recheck()}
                >
                  <RefreshCw className="mr-1 h-3.5 w-3.5" /> {T.recheck}
                </Button>
                {data.status !== 'approved' ? (
                  <Button size="sm" className="h-7 px-2 text-xs" disabled={busy} onClick={() => void approve()}>
                    <CheckCircle2 className="mr-1 h-3.5 w-3.5" /> {T.approve}
                  </Button>
                ) : (
                  data.approved_at && (
                    <span className="text-xs text-muted-foreground">{T.approvedAt(data.approved_at.slice(0, 10))}</span>
                  )
                )}
              </div>
            </div>
            {data.check.issues.length > 0 && (
              <ul className="list-disc space-y-0.5 pl-5 text-xs text-amber-800 dark:text-amber-300">
                {data.check.issues.map((i, k) => (
                  <li key={k}>{issueText(i)}</li>
                ))}
              </ul>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-muted-foreground">
                  <tr>
                    <th className="px-1 py-1 text-left font-normal">{T.cmpInvoice}</th>
                    <th className="px-1 py-1 text-left font-normal">{T.cmpWz}</th>
                    <th className="px-1 py-1 text-right font-normal">{T.cmpQty}</th>
                    <th className="px-1 py-1 text-right font-normal">{T.cmpNet}</th>
                    <th className="px-1 py-1 text-left font-normal" />
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {data.check.rows.map((r, k) => (
                    <tr
                      key={k}
                      className={
                        r.status === 'ok'
                          ? ''
                          : r.status === 'not_on_wz'
                            ? 'text-muted-foreground'
                            : 'bg-amber-50 dark:bg-amber-950/30'
                      }
                    >
                      <td className="px-1 py-1">{r.invoice_name ?? '—'}</td>
                      <td className="px-1 py-1">{r.wz_names.join(', ') || '—'}</td>
                      <td className="whitespace-nowrap px-1 py-1 text-right tabular-nums">
                        {r.invoice_qty ?? '—'} / {r.wz_qty ?? '—'}
                      </td>
                      <td className="whitespace-nowrap px-1 py-1 text-right tabular-nums">
                        {money(r.invoice_net)} / {money(r.wz_net)}
                      </td>
                      <td className="whitespace-nowrap px-1 py-1">{T.cmpRow[r.status]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {data.check.wz_net == null && <p className="text-xs text-muted-foreground">{T.cmpNoPrices}</p>}
          </div>
        )}

        {(data.suggestions?.length ?? 0) > 0 && (
          <div className="space-y-2 rounded-md border border-dashed p-2">
            <div className="font-medium">{T.suggTitle}</div>
            <p className="text-xs text-muted-foreground">{T.suggDesc}</p>
            {data.suggestions!.map(sg => (
              <div key={sg.id} className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  <span className="font-medium">{sg.number}</span>
                  <span className="text-xs text-muted-foreground">
                    {' '}
                    · {sg.reasons.map(r => T.suggReason[r]).join(', ')}
                  </span>
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 px-2 text-xs"
                  disabled={busy}
                  onClick={() => void linkIds([sg.id])}
                >
                  {T.suggLink}
                </Button>
              </div>
            ))}
            {data.suggestions!.length > 1 && (
              <Button
                size="sm"
                variant="ghost"
                className="h-7 px-2 text-xs"
                disabled={busy}
                onClick={() => void linkIds(data.suggestions!.map(x => x.id))}
              >
                {T.suggLinkAll}
              </Button>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Input
            className="h-8 w-44"
            placeholder={T.panelLinkPlaceholder}
            value={number}
            maxLength={80}
            onChange={e => setNumber(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && void link()}
          />
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void link()}>
            {T.panelLink}
          </Button>
          {data.notes.length > 0 && (
            <Button size="sm" disabled={busy} onClick={() => void apply()}>
              {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Wand2 className="mr-1 h-4 w-4" />}{' '}
              {T.panelApply}
            </Button>
          )}
          <Link href="/invoices/wz-od-dostawcow" className="text-xs text-primary hover:underline">
            {T.panelOpenWz}
          </Link>
        </div>
      </CardContent>
    </Card>
  )
}
