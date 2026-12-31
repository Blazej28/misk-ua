'use client'

import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { FileWarning, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { missingLine, type MissingItem } from '@/lib/braki/core'
import { sharedGet } from '@/lib/client/shared-get'
import { monthLabelPl } from '@/lib/ksef/booking-month'

/** Panel klienta → „Księgowa prosi o dokumenty”: otwarte pozycje Listy braków (pokazuje się, gdy coś jest). */
export function ClientMissingCard({ companyId }: { companyId: string }) {
  const [items, setItems] = useState<MissingItem[]>([])
  const [noteFor, setNoteFor] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  const read = useCallback(
    async (fresh: boolean) => {
      const r = await sharedGet(`/api/braki?company_id=${encodeURIComponent(companyId)}`, { fresh }).catch(() => null)
      return (r?.json?.items ?? []) as MissingItem[]
    },
    [companyId],
  )
  // Po zapisie zawsze świeża lista
  const load = async () => setItems(await read(true))
  useEffect(() => {
    let off = false
    setItems([])
    void read(false).then(rows => !off && setItems(rows))
    return () => {
      off = true
    }
  }, [read])

  const notNeeded = async (i: MissingItem) => {
    if (!note.trim()) return toast.error('Napisz krótko, dlaczego (np. „to prywatny przelew”)')
    setBusy(true)
    try {
      const r = await fetch('/api/braki', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: companyId, id: i.id, status: 'not_needed', client_note: note }),
      })
      if (!r.ok) return toast.error((await r.json().catch(() => ({}))).error ?? 'Nie udało się')
      toast.success('Przekazane księgowej')
      setNoteFor(null)
      setNote('')
      await load()
    } finally {
      setBusy(false)
    }
  }

  if (!items.length) return null
  return (
    <Card className="border-rose-300/70 bg-rose-50/40 dark:border-rose-500/30 dark:bg-rose-500/5">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <FileWarning className="h-4 w-4 text-rose-600" /> Księgowa prosi o dokumenty ({items.length})
        </CardTitle>
        <CardDescription>
          Dodaj zdjęcie albo plik w „Moje dokumenty” (albo wyślij na WhatsApp). Jeśli coś nie dotyczy firmy, kliknij
          „Nie mam / nie dotyczy”.{' '}
          <Link href="/client/potrzebujemy" className="font-medium text-primary underline-offset-4 hover:underline">
            Załatw wszystko w jednym miejscu →
          </Link>
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        <ul className="space-y-2">
          {items.map(i => (
            <li key={i.id} className="rounded-lg border bg-background px-3 py-2 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 flex-1">
                  <span className="mr-1 text-xs text-muted-foreground">{monthLabelPl(`${i.month}-01`)} ·</span>
                  {missingLine(i)}
                </span>
                <Button asChild size="sm" variant="outline" className="h-7 text-xs">
                  <Link href="/client/documents">
                    <Upload className="mr-1 h-3.5 w-3.5" /> Dodaj dokument
                  </Link>
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 text-xs"
                  onClick={() => setNoteFor(noteFor === i.id ? null : i.id)}
                >
                  Nie mam / nie dotyczy
                </Button>
              </div>
              {noteFor === i.id && (
                <div className="mt-2 flex gap-2">
                  <Input
                    autoFocus
                    placeholder="Dlaczego? np. prywatny zakup, zwrot od kolegi"
                    value={note}
                    onChange={e => setNote(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && notNeeded(i)}
                  />
                  <Button size="sm" disabled={busy} onClick={() => notNeeded(i)}>
                    Wyślij
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}
