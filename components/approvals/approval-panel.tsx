'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, Circle, GitBranch, Loader2, Send, XCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { APPROVAL_STATUS_LABELS, type ApprovalStatus, type ApprovalTarget } from '@/lib/approvals/core'

interface PathView {
  id: string
  name: string
  steps: { name: string; approvers: string[] }[]
}
interface State {
  status: ApprovalStatus | null
  step: number | null
  path: PathView | null
  suggested_path: PathView | null
  has_paths: boolean
  events: {
    id: string
    step: number | null
    action: string
    user_name: string | null
    note: string | null
    created_at: string
  }[]
  can_act: boolean
  acting_as_admin: boolean
  can_start: boolean
  can_cancel: boolean
}

const ACTION_LABELS: Record<string, string> = {
  started: 'wysłano do akceptacji',
  approved: 'zaakceptowano',
  rejected: 'odrzucono',
  cancelled: 'anulowano akceptację',
}

export const approvalBadgeClass: Record<ApprovalStatus, string> = {
  pending: 'border-amber-300 bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300',
  approved: 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300',
  rejected: 'border-red-300 bg-red-50 text-red-800 dark:bg-red-500/10 dark:text-red-300',
}

/** Akceptacja faktury na karcie faktury: etapy, kto akceptuje, „Akceptuj” / „Odrzuć”, historia. Bez ścieżek w firmie – nic. */
export function ApprovalPanel({ type, id, onChange }: { type: ApprovalTarget; id: string; onChange?: () => void }) {
  const [s, setS] = useState<State | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    const res = await fetch(`/api/approvals/${type}/${id}`).catch(() => null)
    if (!res?.ok) return
    setS(await res.json())
  }, [type, id])
  useEffect(() => {
    load()
  }, [load])

  const act = async (action: 'approve' | 'reject' | 'start' | 'cancel') => {
    if (action === 'reject' && !note.trim()) {
      toast.error('Wpisz powód odrzucenia')
      return
    }
    setBusy(action)
    try {
      const res = await fetch(`/api/approvals/${type}/${id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, note }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || 'Nie udało się')
      toast.success(json.message || 'Zapisano')
      setNote('')
      await load()
      onChange?.()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  if (!s || (!s.status && !s.can_start)) return null
  const path = s.path ?? s.suggested_path
  const lastStep = s.path ? (s.step ?? 0) + 1 >= s.path.steps.length : false

  return (
    <Card className={s.status === 'pending' ? 'border-amber-300 dark:border-amber-500/40' : undefined}>
      <CardHeader className="pb-3">
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          <GitBranch className="h-4 w-4" /> Akceptacja
          {s.status && (
            <Badge variant="outline" className={approvalBadgeClass[s.status]}>
              {APPROVAL_STATUS_LABELS[s.status]}
            </Badge>
          )}
          {path && <span className="text-sm font-normal text-muted-foreground">ścieżka „{path.name}”</span>}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {path && (
          <ol className="space-y-1.5 text-sm">
            {path.steps.map((st, i) => {
              const done = s.path && (s.status === 'approved' || (s.step ?? 0) > i)
              const current = s.path && s.status === 'pending' && s.step === i
              const rejected = s.path && s.status === 'rejected' && s.step === i
              return (
                <li key={i} className="flex items-start gap-2">
                  {done ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
                  ) : rejected ? (
                    <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                  ) : (
                    <Circle
                      className={`mt-0.5 h-4 w-4 shrink-0 ${current ? 'text-amber-700 dark:text-amber-400' : 'text-muted-foreground'}`}
                    />
                  )}
                  <span className={current ? 'font-medium' : undefined}>
                    {i + 1}. {st.name}: <span className="text-muted-foreground">{st.approvers.join(', ') || '—'}</span>
                    {current && <span className="ml-1 text-amber-700 dark:text-amber-400">(teraz)</span>}
                  </span>
                </li>
              )
            })}
          </ol>
        )}

        {s.can_act && (
          <div className="space-y-2 rounded-lg border bg-muted/30 p-3">
            {s.acting_as_admin && (
              <p className="text-xs text-muted-foreground">
                Decydujesz jako administrator firmy (nie jesteś akceptującym tego etapu).
              </p>
            )}
            <Textarea
              value={note}
              onChange={e => setNote(e.target.value)}
              rows={2}
              placeholder="Uwaga (przy odrzuceniu wymagana)…"
            />
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => act('approve')} disabled={!!busy}>
                {busy === 'approve' ? (
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="mr-1.5 h-4 w-4" />
                )}
                {lastStep && type === 'sale' ? 'Akceptuj i wyślij do KSeF' : 'Akceptuj'}
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="text-red-700"
                onClick={() => act('reject')}
                disabled={!!busy}
              >
                {busy === 'reject' ? (
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                ) : (
                  <XCircle className="mr-1.5 h-4 w-4" />
                )}
                Odrzuć
              </Button>
            </div>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          {s.can_start && (
            <Button size="sm" variant="outline" onClick={() => act('start')} disabled={!!busy}>
              {busy === 'start' ? (
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
              ) : (
                <Send className="mr-1.5 h-4 w-4" />
              )}
              {s.status === 'rejected' ? 'Wyślij ponownie do akceptacji' : 'Wyślij do akceptacji'}
            </Button>
          )}
          {s.can_cancel && s.status && (
            <Button size="sm" variant="ghost" onClick={() => act('cancel')} disabled={!!busy}>
              Anuluj akceptację
            </Button>
          )}
        </div>

        {s.events.length > 0 && (
          <div className="border-t pt-2">
            <p className="mb-1 text-xs font-medium text-muted-foreground">Historia</p>
            <ul className="space-y-1 text-xs text-muted-foreground">
              {s.events.map(e => (
                <li key={e.id}>
                  {new Date(e.created_at).toLocaleString(APP_LOCALE, { dateStyle: 'short', timeStyle: 'short' })} ·{' '}
                  {e.user_name ?? 'automatycznie'}: {ACTION_LABELS[e.action] ?? e.action}
                  {e.step !== null && e.action !== 'started' && e.action !== 'cancelled' ? ` (etap ${e.step + 1})` : ''}
                  {e.note ? ` – „${e.note}”` : ''}
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
