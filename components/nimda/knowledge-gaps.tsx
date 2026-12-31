'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Archive, BookOpen, Loader2, Send } from 'lucide-react'
import { toast } from 'sonner'
import { APP_LOCALE } from '@/lib/country'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Textarea } from '@/components/ui/textarea'
import type { GapGroup } from '@/lib/si-msk/knowledge-gaps-core'

type Scope = 'all' | 'company'

async function call(method: 'POST' | 'PATCH', body: Record<string, unknown>) {
  const r = await fetch('/api/nimda/si-msk', {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(d.error || 'Nie udało się zapisać')
  return d as { remembered?: boolean }
}

/**
 * Kolejka „MiSKa nie wiedziała” (/nimda/si-msk, pierwszy widok): podobne pytania w jednej karcie.
 * Jedna odpowiedź → zapis w wiedzy MiSKi (raz), wysyłka tylko do osób, które czekają na odpowiedź
 * (pytanie przekazane administracji), reszta pytań z grupy trafia do archiwum.
 */
export function KnowledgeGaps({ groups, onDone }: { groups: GapGroup[]; onDone: () => void }) {
  const [text, setText] = useState<Record<number, string>>({})
  const [scope, setScope] = useState<Record<number, Scope>>({})
  const [busy, setBusy] = useState<number | null>(null)

  if (!groups.length)
    return (
      <p className="py-4 text-center text-sm text-zinc-400">
        Kolejka pusta – nie ma pytań, na które MiSKa nie znała odpowiedzi.
      </p>
    )

  const answer = async (i: number, g: GapGroup) => {
    const reply = (text[i] ?? '').trim()
    if (reply.length < 2) return toast.error('Wpisz odpowiedź')
    const remember = scope[i] ?? 'all'
    setBusy(i)
    let remembered = false
    let sent = 0
    try {
      // Zapis w wiedzy raz (przy pierwszym pytaniu); osoby czekające dostają odpowiedź
      for (const id of g.ids) {
        const first = id === g.ids[0]
        if (g.waitingIds.includes(id)) {
          const d = await call('POST', { id, reply, remember: first ? remember : null })
          sent++
          if (first) remembered = !!d.remembered
        } else {
          if (first) remembered = !!(await call('POST', { id, reply, remember, remember_only: true })).remembered
          await call('PATCH', { id, reviewed: true })
        }
      }
      toast.success(
        [
          remembered ? 'MiSKa zapamiętała odpowiedź' : 'Odpowiedź nie trafiła do wiedzy',
          sent ? `wysłano ${sent} ${sent === 1 ? 'osobie' : 'osobom'}` : null,
          `${g.count} ${g.count === 1 ? 'pytanie' : 'pytań'} w archiwum`,
        ]
          .filter(Boolean)
          .join(' · '),
      )
      setText(p => ({ ...p, [i]: '' }))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
      onDone()
    }
  }

  const archive = async (i: number, g: GapGroup) => {
    setBusy(i)
    try {
      for (const id of g.ids) await call('PATCH', { id, reviewed: true })
      toast.success('Grupa w archiwum')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
      onDone()
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-zinc-400">
        Podobne pytania są połączone. Odpowiedź zapisuje się w wiedzy MiSKi (raz na grupę), trafia do osób, które
        czekają na odpowiedź, a pytania z grupy przechodzą do archiwum. Najpierw grupy, w których ktoś czeka, potem
        najczęstsze.
      </p>
      {groups.map((g, i) => (
        <Card key={g.ids[0]} className="border-amber-500/30 bg-zinc-900">
          <CardContent className="space-y-2 p-4 text-sm">
            <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
              <Badge variant="outline" className="border-amber-500/50 text-amber-400">
                {g.count}× · {g.companies} {g.companies === 1 ? 'firma' : 'firm'}
              </Badge>
              {g.waiting > 0 && (
                <Badge variant="outline" className="border-sky-500/50 text-sky-400">
                  czeka na odpowiedź: {g.waiting}
                </Badge>
              )}
              <span>ostatnio {new Date(g.latest).toLocaleString(APP_LOCALE)}</span>
            </div>
            <p className="font-medium text-zinc-100">{g.question}</p>
            {g.known && (
              <div className="rounded border border-emerald-700/40 bg-emerald-950/30 p-2 text-xs text-emerald-200">
                <BookOpen className="mr-1 inline h-3 w-3" />W wiedzy jest już podobny wpis: „{g.known.question}”.
                Sprawdź go w{' '}
                <Link href="/nimda/si-msk/wiedza" className="underline">
                  Wiedzy MiSKi
                </Link>{' '}
                – może jest niepełny albo nieaktualny.
              </div>
            )}
            <Textarea
              value={text[i] ?? ''}
              onChange={e => setText(p => ({ ...p, [i]: e.target.value }))}
              placeholder="Odpowiedź dla MiSKi (jak by odpowiedziała księgowa albo obsługa programu)…"
              className="min-h-[80px] border-zinc-700 bg-zinc-950"
              maxLength={4000}
            />
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={scope[i] ?? 'all'}
                onChange={e => setScope(p => ({ ...p, [i]: e.target.value as Scope }))}
                className="h-9 rounded-md border border-zinc-700 bg-zinc-900 px-2 text-xs"
                aria-label="Zapamiętaj dla"
              >
                <option value="all">Zapamiętaj dla wszystkich firm</option>
                <option value="company">Zapamiętaj tylko dla firmy pytającego</option>
              </select>
              <Button size="sm" onClick={() => answer(i, g)} disabled={busy !== null}>
                {busy === i ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Send className="mr-1 h-4 w-4" />}
                Odpowiedz i zapamiętaj
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="border-zinc-700 bg-zinc-900"
                onClick={() => archive(i, g)}
                disabled={busy !== null}
              >
                <Archive className="mr-1 h-4 w-4" />
                Do archiwum bez odpowiedzi
              </Button>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  )
}
