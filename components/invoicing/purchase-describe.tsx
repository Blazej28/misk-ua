'use client'

import { APP_LOCALE } from '@/lib/country'
import { notifyListChanged, PURCHASES_CHANGED } from '@/lib/live-list'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { SCROLL_KEY_PURCHASES, useDocLink } from '@/lib/list-scroll'
import { CheckCircle2, ClipboardList, FolderKanban, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { noticeAction } from '@/components/purchases/purchase-notices'
import { NOTICE_UI } from '@/lib/purchases/notice-texts'

export interface DescribeInfo {
  submitted_by_name: string | null
  suggested_project: { id: string; name: string } | null
  can_describe: boolean
}

async function describe(invoiceId: string, body: Record<string, unknown>) {
  const res = await fetch(`/api/ksef/inbox/${invoiceId}/describe`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const j = (await res.json().catch(() => ({}))) as { error?: string }
  if (!res.ok) throw new Error(j.error ?? 'Nie udało się zapisać')
}

const money = (v: number | string | null | undefined, c?: string | null) =>
  `${Number(v ?? 0).toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${!c || c === 'UAH' ? 'грн' : c}`

/**
 * Faktura od pracownika (WhatsApp / bez uprawnienia „Faktury”): czeka na opis fakturzystki.
 * Projekt z odczytu AI jest tylko podpowiedzią — do projektu trafia po zatwierdzeniu.
 */
export function DescribeBanner({
  invoiceId,
  info,
  projectId,
  onDone,
}: {
  invoiceId: string
  info: DescribeInfo
  projectId: string | null
  onDone: () => void
}) {
  const [busy, setBusy] = useState<string | null>(null)
  const run = async (key: string, body: Record<string, unknown>, ok: string) => {
    setBusy(key)
    try {
      await describe(invoiceId, body)
      toast.success(ok)
      notifyListChanged(PURCHASES_CHANGED, { ids: [invoiceId] })
      onDone()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }
  const s = info.suggested_project
  return (
    <div className="space-y-2 rounded-lg border border-sky-300 bg-sky-50/70 p-4 text-sm dark:border-sky-500/40 dark:bg-sky-500/10">
      <p className="flex items-center gap-2 font-semibold">
        <ClipboardList className="h-4 w-4" /> Do opisu
        {info.submitted_by_name ? ` – przysłał(a) ${info.submitted_by_name}` : ''}
      </p>
      <p className="text-muted-foreground">
        Faktura od pracownika nie trafia sama do projektu. Sprawdź zakup i przypisz projekt (niżej albo podpowiedzią
        AI), a potem zatwierdź opis.
        {s && (
          <>
            {' '}
            AI proponuje: <b className="text-foreground">{s.name}</b>.
          </>
        )}
      </p>
      {info.can_describe ? (
        <div className="flex flex-wrap gap-2">
          {s && s.id !== projectId && (
            <Button
              size="sm"
              disabled={!!busy}
              onClick={() => run('suggested', { project_id: s.id }, `Przypisano do projektu ${s.name}`)}
            >
              {busy === 'suggested' ? (
                <Loader2 className="mr-1 h-4 w-4 animate-spin" />
              ) : (
                <FolderKanban className="mr-1 h-4 w-4" />
              )}
              Przypisz do: {s.name}
            </Button>
          )}
          <Button
            size="sm"
            variant={s && s.id !== projectId ? 'outline' : 'default'}
            disabled={!!busy}
            onClick={() => run('ok', {}, 'Opis zatwierdzony')}
          >
            {busy === 'ok' ? (
              <Loader2 className="mr-1 h-4 w-4 animate-spin" />
            ) : (
              <CheckCircle2 className="mr-1 h-4 w-4" />
            )}
            {projectId ? 'Zatwierdź opis' : 'Zatwierdź bez projektu (koszt ogólny)'}
          </Button>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          Opis zatwierdza osoba z uprawnieniem „Faktury” (fakturzystka albo właściciel).
        </p>
      )}
    </div>
  )
}

interface QueueRow {
  id: string
  invoice_number: string
  issue_date: string | null
  seller_name: string | null
  gross_amount: number | string
  currency: string | null
  notes: string | null
  submitted_by_name: string | null
  created_at: string
  refund_status: string | null
  suggested: { id: string; name: string } | null
  notice?: { id: string; user_name: string | null; seller: string | null; gross_amount: number | string | null } | null
}

/** Zakupy: faktury od pracowników czekające na opis (widzi fakturzystka i właściciel). */
export function PurchasesToDescribeCard({ companyId }: { companyId: string }) {
  const docLink = useDocLink(SCROLL_KEY_PURCHASES)
  const [rows, setRows] = useState<QueueRow[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/invoicing/purchases-to-describe?companyId=${encodeURIComponent(companyId)}`, {
        cache: 'no-store',
      })
      if (!res.ok) return setRows([])
      setRows(((await res.json()) as { invoices: QueueRow[] }).invoices ?? [])
    } catch {
      setRows([])
    }
  }, [companyId])
  useEffect(() => {
    load()
  }, [load])

  const assign = async (r: QueueRow) => {
    if (!r.suggested) return
    setBusy(r.id)
    try {
      await describe(r.id, { project_id: r.suggested.id })
      toast.success(`${r.seller_name ?? 'Faktura'} → ${r.suggested.name}`)
      await load()
      notifyListChanged(PURCHASES_CHANGED, { ids: [r.id] })
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const confirmNotice = async (r: QueueRow) => {
    if (!r.notice) return
    setBusy(r.id)
    try {
      await noticeAction(r.notice.id, 'confirm')
      toast.success(NOTICE_UI.confirmedToast)
      await load()
      notifyListChanged(PURCHASES_CHANGED, { ids: [r.id] })
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  if (!rows.length) return null
  return (
    <div className="mb-6 rounded-lg border border-sky-300 bg-sky-50/60 p-4 dark:border-sky-500/40 dark:bg-sky-500/10">
      <h3 className="flex items-center gap-2 font-semibold">
        <ClipboardList className="h-4 w-4" /> Do opisu – faktury od pracowników{' '}
        <Badge variant="secondary">{rows.length}</Badge>
      </h3>
      <p className="mb-3 text-sm text-muted-foreground">
        Faktury i paragony przysłane przez pracowników (WhatsApp) nie trafiają same do projektu. Sprawdź zakup, przypisz
        projekt i zatwierdź opis.
      </p>
      <ul className="divide-y rounded-md border bg-background">
        {rows.map(r => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">
                {r.seller_name ?? 'Zakup'} · {money(r.gross_amount, r.currency)}
                {r.refund_status === 'to_refund' && (
                  <span className="ml-2 text-xs font-normal text-rose-600">do zwrotu</span>
                )}
              </p>
              <p className="truncate text-xs text-muted-foreground">
                {[
                  r.notice
                    ? NOTICE_UI.queueHint(
                        r.notice.user_name,
                        r.notice.seller,
                        NOTICE_UI.money(Number(r.notice.gross_amount ?? 0)),
                      )
                    : null,
                  r.notes,
                  r.submitted_by_name ? `przysłał(a) ${r.submitted_by_name}` : null,
                  r.issue_date ? new Date(r.issue_date + 'T12:00:00').toLocaleDateString(APP_LOCALE) : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {r.notice ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy === r.id}
                  onClick={() => confirmNotice(r)}
                  title={NOTICE_UI.queueHint(
                    r.notice.user_name,
                    r.notice.seller,
                    NOTICE_UI.money(Number(r.notice.gross_amount ?? 0)),
                  )}
                >
                  {busy === r.id ? (
                    <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="mr-1 h-4 w-4" />
                  )}
                  {NOTICE_UI.confirm}
                </Button>
              ) : (
                r.suggested && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy === r.id}
                    onClick={() => assign(r)}
                    title="Przypisz do projektu proponowanego przez AI i zatwierdź opis"
                  >
                    {busy === r.id ? (
                      <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                    ) : (
                      <FolderKanban className="mr-1 h-4 w-4" />
                    )}
                    {r.suggested.name}
                  </Button>
                )
              )}
              <Button size="sm" asChild>
                <Link {...docLink(`/ksef/${r.id}?from=invoices`)}>Opisz</Link>
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
