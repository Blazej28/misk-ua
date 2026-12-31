'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { monthLabelLower } from '@/lib/months'
import { api } from './api'

export interface PeriodConflictInfo {
  run_date: string
  months: string[]
  invoices: { id: string; number: string | null; status: string }[]
}

/**
 * Harmonogram faktury biura stoi, bo za ten okres jest już inna faktura dla klienta (np. wystawiona ręcznie).
 * Biuro decyduje: okres już rozliczony (harmonogram idzie dalej bez faktury) albo osobna usługa (wystaw).
 */
export function PeriodConflict({
  scheduleId,
  conflict,
  onDone,
}: {
  scheduleId: string
  conflict: PeriodConflictInfo
  onDone: () => void | Promise<void>
}) {
  const [busy, setBusy] = useState<'skip' | 'separate' | null>(null)
  const decide = async (decision: 'skip' | 'separate') => {
    setBusy(decision)
    try {
      const r = await api<{ number?: string; error?: string }>(`/api/invoicing/recurring/${scheduleId}/run`, {
        method: 'POST',
        // Termin jeszcze przed nami: serwer utworzy tylko szkic zamiast faktury z datą w przyszłości
        body: JSON.stringify({ decision, draft: true }),
      })
      if (decision === 'skip') toast.success('Okres oznaczony jako rozliczony')
      else if (r.number) toast.success(`Wystawiono ${r.number}`)
      else toast.info('Utworzono szkic faktury')
      if (r.error) toast.warning(r.error)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
      await onDone()
    }
  }
  return (
    <div className="mt-2 space-y-2 rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
      <p>
        Za okres {conflict.months.map(monthLabelLower).join(', ')} jest już faktura biura dla tego klienta:{' '}
        {conflict.invoices.map((i, n) => (
          <span key={i.id}>
            {n > 0 && ', '}
            <Link href={`/invoices/sales/${i.id}`} className="font-medium underline">
              {i.status === 'draft' ? 'szkic' : (i.number ?? 'bez numeru')}
            </Link>
          </span>
        ))}
        . Druga nie powstała.
      </p>
      <div className="flex flex-wrap gap-1.5">
        <Button size="sm" variant="outline" className="h-7" disabled={!!busy} onClick={() => decide('skip')}>
          {busy === 'skip' && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}
          Okres już rozliczony
        </Button>
        <Button size="sm" variant="outline" className="h-7" disabled={!!busy} onClick={() => decide('separate')}>
          {busy === 'separate' && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}
          To osobna usługa – wystaw
        </Button>
      </div>
    </div>
  )
}
