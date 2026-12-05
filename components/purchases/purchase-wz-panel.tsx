'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { Loader2, PackageCheck, Unlink, Wand2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { api } from '@/components/invoicing/api'
import { WZ_T as T } from '@/lib/purchases/wz-texts'

interface PanelData {
  numbers: string[]
  missing: string[]
  applied_at: string | null
  notes: {
    id: string
    number: string
    issue_date: string | null
    supplier_name: string | null
    lines: { line_no: number; name: string; quantity: number | null; unit: string | null; project: { id: string; name: string } | null }[]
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
    })
  const apply = () => {
    if (!window.confirm(T.panelApplyConfirm)) return
    return run(async () => {
      const r = await api<{ assigned: number; total: number }>(`/api/ksef/inbox/${invoiceId}/wz`, { method: 'POST', body: JSON.stringify({ action: 'apply' }) })
      toast.success(T.panelApplied(r.assigned, r.total))
      onApplied?.()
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
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {data.numbers.length ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-muted-foreground">{T.panelNumbers}:</span>
            {data.numbers.map(n => (
              <Badge key={n} variant={data.missing.includes(n) ? 'outline' : 'secondary'} title={data.missing.includes(n) ? `${T.panelMissing} ${n}` : undefined}>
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
              <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" disabled={busy} onClick={() => void unlink(n.id)}>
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
                      {l.quantity != null && <span className="text-muted-foreground"> · {l.quantity} {l.unit ?? ''}</span>}
                    </span>
                    <span className={l.project ? 'font-medium' : 'text-muted-foreground'}>{l.project?.name ?? T.noProject}</span>
                  </div>
                ))}
            </div>
          </div>
        ))}

        <div className="flex flex-wrap items-center gap-2">
          <Input className="h-8 w-44" placeholder={T.panelLinkPlaceholder} value={number} maxLength={80} onChange={e => setNumber(e.target.value)} onKeyDown={e => e.key === 'Enter' && void link()} />
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void link()}>
            {T.panelLink}
          </Button>
          {data.notes.length > 0 && (
            <Button size="sm" disabled={busy} onClick={() => void apply()}>
              {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Wand2 className="mr-1 h-4 w-4" />} {T.panelApply}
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
