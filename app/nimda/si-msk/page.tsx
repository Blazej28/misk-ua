'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, ArrowLeft, Check, Loader2, MessageSquareText, RefreshCw, Search, ThumbsDown, ThumbsUp, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'

interface Stats {
  total: number
  up: number
  down: number
  rated: number
  commented: number
  no_data: number
  unknown: number
  error: number
  open_issues: number
}
interface Item {
  id: string
  role: string | null
  question: string
  answer: string | null
  flagged: boolean
  flag_reason: 'no_data' | 'unknown' | 'error' | null
  flag_detail: string | null
  rating: 1 | -1 | null
  comment: string | null
  reviewed_at: string | null
  created_at: string
  companies: { name: string } | null
  users: { name: string | null; email: string | null } | null
}

const FILTERS = [
  { key: 'issues', label: 'Do sprawdzenia' },
  { key: 'down', label: 'Łapka w dół' },
  { key: 'commented', label: 'Z komentarzem' },
  { key: 'flagged', label: 'Zgłoszenia automatyczne' },
  { key: 'up', label: 'Łapka w górę' },
  { key: 'all', label: 'Wszystkie' },
] as const

const REASON: Record<string, string> = {
  no_data: 'Nie pobrano danych',
  unknown: 'SI MSK nie wiedziała',
  error: 'Błąd SI MSK',
}

export default function SiMskAdminPage() {
  const [filter, setFilter] = useState<string>('issues')
  const [days, setDays] = useState(30)
  const [q, setQ] = useState('')
  const [stats, setStats] = useState<Stats | null>(null)
  const [items, setItems] = useState<Item[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const p = new URLSearchParams({ filter, days: String(days) })
      if (q.trim()) p.set('q', q.trim())
      const r = await fetch(`/api/nimda/si-msk?${p}`, { cache: 'no-store' })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'Błąd')
      setStats(d.stats)
      setItems(d.items)
      setError(null)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [filter, days, q])

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, days])

  const markReviewed = async (id: string, reviewed: boolean) => {
    const r = await fetch('/api/nimda/si-msk', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, reviewed }),
    })
    if (!r.ok) return toast.error('Nie udało się zapisać')
    load()
  }

  const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : '–')

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 text-zinc-100 md:p-8">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <Link href="/nimda" className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-400 hover:text-zinc-200">
            <ArrowLeft className="h-4 w-4" /> Panel
          </Link>
          <h1 className="text-2xl font-bold">SI MSK: oceny i zgłoszenia</h1>
          <p className="text-sm text-zinc-400">Łapki, komentarze użytkowników i automatyczne zgłoszenia (brak danych, „nie wiem”, błędy).</p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={days}
            onChange={e => setDays(Number(e.target.value))}
            className="h-9 rounded-md border border-zinc-700 bg-zinc-900 px-2 text-sm"
            aria-label="Okres"
          >
            <option value={7}>7 dni</option>
            <option value={30}>30 dni</option>
            <option value={90}>90 dni</option>
            <option value={365}>rok</option>
          </select>
          <Button variant="outline" size="sm" onClick={load} className="border-zinc-700 bg-zinc-900">
            <RefreshCw className="mr-2 h-4 w-4" /> Odśwież
          </Button>
        </div>
      </div>

      {stats && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-7">
          {[
            ['Pytania', stats.total, ''],
            ['Do sprawdzenia', stats.open_issues, 'text-amber-400'],
            ['Łapka w górę', stats.up, 'text-emerald-400'],
            ['Łapka w dół', stats.down, 'text-red-400'],
            ['Zadowolenie', pct(stats.up, stats.rated), ''],
            ['Nie wiedziała / brak danych', stats.unknown + stats.no_data, 'text-amber-400'],
            ['Błędy', stats.error, 'text-red-400'],
          ].map(([label, value, cls]) => (
            <Card key={label as string} className="border-zinc-800 bg-zinc-900">
              <CardContent className="p-4">
                <div className={`text-2xl font-bold ${cls}`}>{value}</div>
                <div className="text-xs text-zinc-400">{label}</div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap gap-2">
          {FILTERS.map(f => (
            <Button
              key={f.key}
              size="sm"
              variant={filter === f.key ? 'default' : 'outline'}
              className={filter === f.key ? '' : 'border-zinc-700 bg-zinc-900'}
              onClick={() => setFilter(f.key)}
            >
              {f.label}
            </Button>
          ))}
        </div>
        <form
          className="flex gap-2"
          onSubmit={e => {
            e.preventDefault()
            load()
          }}
        >
          <Input value={q} onChange={e => setQ(e.target.value)} placeholder="Szukaj w pytaniach, odpowiedziach…" className="border-zinc-700 bg-zinc-900" />
          <Button type="submit" size="icon" variant="outline" className="border-zinc-700 bg-zinc-900" aria-label="Szukaj">
            <Search className="h-4 w-4" />
          </Button>
        </form>
      </div>

      {loading ? (
        <div className="flex justify-center py-10">
          <Loader2 className="h-6 w-6 animate-spin text-zinc-400" />
        </div>
      ) : error ? (
        <p className="py-8 text-center text-sm text-zinc-400">{error}</p>
      ) : items.length === 0 ? (
        <p className="py-8 text-center text-sm text-zinc-400">Brak pozycji w tym widoku.</p>
      ) : (
        <div className="space-y-3">
          {items.map(it => (
            <Card key={it.id} className="border-zinc-800 bg-zinc-900">
              <CardContent className="space-y-2 p-4 text-sm">
                <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                  <span>{new Date(it.created_at).toLocaleString('pl-PL')}</span>
                  <span>·</span>
                  <span className="text-zinc-200">{it.companies?.name ?? 'firma'}</span>
                  <span>·</span>
                  <span>{it.users?.name || it.users?.email || 'użytkownik'}</span>
                  {it.role && <span>({it.role})</span>}
                  {it.flag_reason && (
                    <Badge variant="outline" className="border-amber-500/50 text-amber-400">
                      <AlertTriangle className="mr-1 h-3 w-3" />
                      {REASON[it.flag_reason]}
                    </Badge>
                  )}
                  {it.rating === 1 && <ThumbsUp className="h-4 w-4 text-emerald-400" aria-label="Łapka w górę" />}
                  {it.rating === -1 && <ThumbsDown className="h-4 w-4 text-red-400" aria-label="Łapka w dół" />}
                  {it.reviewed_at && <Badge variant="outline" className="border-zinc-600 text-zinc-400">sprawdzone</Badge>}
                </div>
                <div>
                  <span className="text-zinc-400">Pytanie: </span>
                  <span className="whitespace-pre-wrap">{it.question}</span>
                </div>
                <div className="rounded-md bg-zinc-950/60 p-2 text-zinc-300">
                  <span className="text-zinc-500">Odpowiedź: </span>
                  <span className="whitespace-pre-wrap">{it.answer ?? '(brak – błąd)'}</span>
                </div>
                {it.flag_detail && <div className="text-xs text-amber-300/80">Powód: {it.flag_detail}</div>}
                {it.comment && (
                  <div className="flex gap-2 text-zinc-200">
                    <MessageSquareText className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
                    <span className="whitespace-pre-wrap">{it.comment}</span>
                  </div>
                )}
                <div className="flex justify-end">
                  {it.reviewed_at ? (
                    <Button size="sm" variant="ghost" onClick={() => markReviewed(it.id, false)}>
                      <Undo2 className="mr-1 h-4 w-4" /> Przywróć
                    </Button>
                  ) : (
                    <Button size="sm" variant="outline" className="border-zinc-700 bg-zinc-900" onClick={() => markReviewed(it.id, true)}>
                      <Check className="mr-1 h-4 w-4" /> Sprawdzone
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
