'use client'

import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/http/client'
import { formatMinutes } from '@/lib/office/time-core'
import { needsApproval } from '@/lib/office/time-approvals-core'
import { monthLabelLower } from '@/lib/months'

interface View {
  tracked_minutes: number
  people: { name: string; minutes: number }[]
  approval: { minutes: number; tracked_minutes: number } | null
}

const clock = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`

/**
 * Zatwierdzenie czasu z licznika do faktury biura: ile naliczył program przy kliencie w miesiącu (na osobę)
 * i ile z tego idzie na fakturę. Bez zatwierdzenia ten czas nie jest fakturowany.
 */
export function TimeApprovalDialog({
  officeId,
  client,
  month,
  onClose,
  onSaved,
}: {
  officeId: string
  client: { id: string; name?: string }
  month: string
  onClose: () => void
  onSaved: () => void
}) {
  const [d, setD] = useState<View | null>(null)
  const [error, setError] = useState('')
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let off = false
    const q = new URLSearchParams({ view: 'approval', office: officeId, client: client.id, month })
    api<View>(`/api/office/time?${q}`)
      .then(r => {
        if (off) return
        setD(r)
        setValue(
          clock(r.approval && !needsApproval(r.tracked_minutes, r.approval) ? r.approval.minutes : r.tracked_minutes),
        )
      })
      .catch(e => !off && setError((e as Error).message))
    return () => {
      off = true
    }
  }, [officeId, client.id, month])

  const send = async (body: Record<string, unknown>, ok: string) => {
    setBusy(true)
    try {
      await api('/api/office/time', {
        method: 'POST',
        body: JSON.stringify({ ...body, company_id: client.id, month, office: officeId }),
      })
      toast.success(ok)
      onSaved()
      onClose()
    } catch (e) {
      toast.error((e as Error).message)
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Czas w programie do faktury</DialogTitle>
          <DialogDescription>
            {client.name ? `${client.name} · ` : ''}
            {monthLabelLower(month)}
          </DialogDescription>
        </DialogHeader>
        {error ? (
          <p className="text-sm text-destructive">{error}</p>
        ) : !d ? (
          <div className="flex justify-center p-6">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : (
          <div className="space-y-3 text-sm">
            <div className="rounded-md border">
              {d.people.map((p, i) => (
                <div key={i} className="flex justify-between gap-2 border-b px-3 py-1.5">
                  <span className="min-w-0 truncate">{p.name}</span>
                  <span className="whitespace-nowrap">{formatMinutes(p.minutes)}</span>
                </div>
              ))}
              <div className="flex justify-between gap-2 px-3 py-1.5 font-medium">
                <span>Licznik razem</span>
                <span className="whitespace-nowrap">{formatMinutes(d.tracked_minutes)}</span>
              </div>
            </div>
            {d.approval && needsApproval(d.tracked_minutes, d.approval) && (
              <p className="text-amber-700 dark:text-amber-300">
                Od zatwierdzenia przybyło {formatMinutes(d.tracked_minutes - d.approval.tracked_minutes)}. Sprawdź czas
                i zatwierdź ponownie.
              </p>
            )}
            <div className="space-y-1">
              <Label htmlFor="czas-do-faktury">Czas do faktury</Label>
              <Input
                id="czas-do-faktury"
                value={value}
                onChange={e => setValue(e.target.value)}
                className="w-32"
                placeholder="np. 3:30"
              />
              <p className="text-xs text-muted-foreground">
                Możesz go zmniejszyć; 0 oznacza, że tego czasu nie fakturujesz. Na fakturze godziny zaokrąglają się do
                kwadransa w górę.
              </p>
            </div>
          </div>
        )}
        <DialogFooter className="gap-2">
          {d?.approval && (
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => send({ action: 'unapprove' }, 'Cofnięto zatwierdzenie')}
            >
              Cofnij zatwierdzenie
            </Button>
          )}
          <Button
            disabled={busy || !d || !value.trim()}
            onClick={() => send({ action: 'approve', duration: value }, 'Zatwierdzono czas do faktury')}
          >
            Zatwierdź
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
