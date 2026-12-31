'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { CheckCircle2, Loader2, Mic, RefreshCw, Undo2, X, XCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { notifyListChanged, PURCHASES_CHANGED } from '@/lib/live-list'
import { NOTICE_UI as U } from '@/lib/purchases/notice-texts'

export interface NoticeView {
  id: string
  user_name: string | null
  channel: string
  transcript: string
  seller: string | null
  gross_amount: number | string | null
  currency: string | null
  purchase_date: string
  project_id: string | null
  project_name: string | null
  project_text: string | null
  splits: {
    item: string
    amount: number | null
    project_id: string | null
    project_text: string | null
    project_name: string | null
  }[]
  status: 'pending' | 'suggested' | 'matched' | 'cancelled'
  invoice_id: string | null
  matched_auto: boolean
  split_applied: boolean
  created_at: string
}

export async function noticeAction(id: string, action: 'confirm' | 'reject' | 'undo' | 'cancel') {
  const res = await fetch(`/api/purchases/notices/${id}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action }),
  })
  const j = (await res.json().catch(() => ({}))) as { error?: string }
  if (!res.ok) throw new Error(j.error ?? U.error)
}

const amountOf = (n: Pick<NoticeView, 'gross_amount'>) => U.money(Number(n.gross_amount ?? 0))
const ageDays = (iso: string) => Math.floor((Date.now() - Date.parse(`${iso}T12:00:00`)) / 86_400_000)

function Splits({ n }: { n: NoticeView }) {
  if (!n.splits.length) return null
  return (
    <span className="block text-xs text-muted-foreground">
      {U.splitLabel}{' '}
      {n.splits
        .map(s =>
          U.splitTo(s.item, s.amount != null ? U.money(s.amount) : null, s.project_name ?? s.project_text ?? '?'),
        )
        .join('; ')}
    </span>
  )
}

/** Faktury → Zakupy: zapowiedzi czekające na fakturę (fakturzystka / właściciel). */
export function PurchaseNoticesCard({ companyId }: { companyId: string }) {
  const [rows, setRows] = useState<NoticeView[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/purchases/notices?companyId=${encodeURIComponent(companyId)}`, {
        cache: 'no-store',
      })
      setRows(res.ok ? (((await res.json()) as { notices: NoticeView[] }).notices ?? []) : [])
    } catch {
      setRows([])
    }
  }, [companyId])
  useEffect(() => {
    load()
  }, [load])

  const rematch = async () => {
    setBusy('rematch')
    try {
      const res = await fetch('/api/purchases/notices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId, action: 'rematch' }),
      })
      const j = (await res.json().catch(() => ({}))) as { matched?: number; error?: string }
      if (!res.ok) throw new Error(j.error ?? U.error)
      toast.success(U.refreshed(j.matched ?? 0))
      if (j.matched) notifyListChanged(PURCHASES_CHANGED, {})
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }
  const cancel = async (n: NoticeView) => {
    setBusy(n.id)
    try {
      await noticeAction(n.id, 'cancel')
      toast.success(U.cancelled)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  if (!rows.length) return null
  return (
    <div className="mb-6 rounded-lg border border-violet-300 bg-violet-50/60 p-4 dark:border-violet-500/40 dark:bg-violet-500/10">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 font-semibold">
          <Mic className="h-4 w-4" /> {U.cardTitle} <Badge variant="secondary">{rows.length}</Badge>
        </h3>
        <Button size="sm" variant="outline" disabled={!!busy} onClick={rematch}>
          {busy === 'rematch' ? (
            <Loader2 className="mr-1 h-4 w-4 animate-spin" />
          ) : (
            <RefreshCw className="mr-1 h-4 w-4" />
          )}
          {U.refresh}
        </Button>
      </div>
      <p className="mb-3 mt-1 text-sm text-muted-foreground">{U.cardHint}</p>
      <ul className="divide-y rounded-md border bg-background">
        {rows.map(n => {
          const age = ageDays(n.purchase_date)
          return (
            <li key={n.id} className="px-3 py-2 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">
                    {n.seller ?? '?'} · {amountOf(n)} · {U.day(n.purchase_date)} →{' '}
                    {n.project_name ?? n.project_text ?? U.noProject}
                    {n.status === 'suggested' ? (
                      <Badge className="ml-2" variant="outline">
                        {U.suggested}
                      </Badge>
                    ) : age >= 14 ? (
                      <span className="ml-2 text-xs font-normal text-rose-600">{U.overdue(age)}</span>
                    ) : (
                      <span className="ml-2 text-xs font-normal text-muted-foreground">{U.pending}</span>
                    )}
                  </p>
                  <Splits n={n} />
                  <p className="truncate text-xs text-muted-foreground">{U.from(n.user_name, n.channel)}</p>
                  {open === n.id && (
                    <p className="mt-1 whitespace-pre-wrap rounded bg-muted/50 p-2 text-xs">„{n.transcript}”</p>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="ghost" onClick={() => setOpen(open === n.id ? null : n.id)}>
                    {U.showTranscript}
                  </Button>
                  {n.invoice_id && (
                    <Button size="sm" asChild>
                      <Link href={`/ksef/${n.invoice_id}?from=invoices`}>{U.openInvoice}</Link>
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy === n.id}
                    onClick={() => cancel(n)}
                    title={U.cancel}
                  >
                    {busy === n.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <X className="h-4 w-4" />}
                    <span className="sr-only sm:not-sr-only sm:ml-1">{U.cancel}</span>
                  </Button>
                </div>
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** Karta faktury zakupowej: opis z zapowiedzi („Cofnij”) albo podpowiedź do potwierdzenia („Tak, to ta” / „To nie ta”). */
export function PurchaseNoticeBanner({
  invoiceId,
  onLoaded,
  onDone,
}: {
  invoiceId: string
  onLoaded?: (status: NoticeView['status'] | null) => void
  onDone: () => void
}) {
  const [data, setData] = useState<{ notice: NoticeView | null; doubts: string[]; can_edit: boolean } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/purchases/notices?invoiceId=${encodeURIComponent(invoiceId)}`, {
        cache: 'no-store',
      })
      const j = res.ok
        ? ((await res.json()) as { notice: NoticeView | null; doubts?: string[]; can_edit?: boolean })
        : { notice: null }
      setData({ notice: j.notice, doubts: j.doubts ?? [], can_edit: !!j.can_edit })
      onLoaded?.(j.notice?.status ?? null)
    } catch {
      setData(null)
      onLoaded?.(null)
    }
  }, [invoiceId, onLoaded])
  useEffect(() => {
    load()
  }, [load])

  const run = async (action: 'confirm' | 'reject' | 'undo', ok: string) => {
    if (!data?.notice) return
    setBusy(action)
    try {
      await noticeAction(data.notice.id, action)
      toast.success(ok)
      notifyListChanged(PURCHASES_CHANGED, { ids: [invoiceId] })
      await load()
      onDone()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const n = data?.notice
  if (!n) return null
  const target = n.project_name ?? n.project_text ?? U.noProject
  if (n.status === 'matched') {
    return (
      <div className="space-y-1 rounded-lg border border-emerald-300 bg-emerald-50/70 p-4 text-sm dark:border-emerald-500/40 dark:bg-emerald-500/10">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-center gap-2 font-semibold">
            <Mic className="h-4 w-4" /> {n.matched_auto ? U.autoTitle : U.confirmedTitle}
          </p>
          {data.can_edit && (
            <Button size="sm" variant="outline" disabled={!!busy} onClick={() => run('undo', U.undoneToast)}>
              {busy === 'undo' ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Undo2 className="mr-1 h-4 w-4" />}
              {U.undo}
            </Button>
          )}
        </div>
        <p className="text-muted-foreground">
          {U.autoBody(n.user_name, n.purchase_date)} → <b className="text-foreground">{target}</b>
        </p>
        <Splits n={n} />
        <p className="text-xs italic text-muted-foreground">„{n.transcript}”</p>
      </div>
    )
  }
  return (
    <div className="space-y-2 rounded-lg border border-violet-300 bg-violet-50/70 p-4 text-sm dark:border-violet-500/40 dark:bg-violet-500/10">
      <p className="flex items-center gap-2 font-semibold">
        <Mic className="h-4 w-4" /> {U.suggestTitle}
      </p>
      <p className="text-muted-foreground">
        {U.suggestBody({ who: n.user_name, date: n.purchase_date, seller: n.seller, amount: amountOf(n) })} →{' '}
        <b className="text-foreground">{target}</b>
      </p>
      <Splits n={n} />
      <p className="text-xs italic text-muted-foreground">„{n.transcript}”</p>
      {data.doubts.length > 0 && (
        <ul className="list-inside list-disc text-xs text-amber-700 dark:text-amber-400">
          <li className="list-none font-medium">{U.why}</li>
          {data.doubts.map(d => (
            <li key={d}>{U.reasons[d] ?? d}</li>
          ))}
        </ul>
      )}
      {data.can_edit && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={!!busy} onClick={() => run('confirm', U.confirmedToast)}>
            {busy === 'confirm' ? (
              <Loader2 className="mr-1 h-4 w-4 animate-spin" />
            ) : (
              <CheckCircle2 className="mr-1 h-4 w-4" />
            )}
            {U.confirm}
          </Button>
          <Button size="sm" variant="outline" disabled={!!busy} onClick={() => run('reject', U.rejectedToast)}>
            {busy === 'reject' ? (
              <Loader2 className="mr-1 h-4 w-4 animate-spin" />
            ) : (
              <XCircle className="mr-1 h-4 w-4" />
            )}
            {U.reject}
          </Button>
        </div>
      )}
    </div>
  )
}
