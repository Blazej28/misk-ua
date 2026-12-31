'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Lightbulb, Loader2, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Textarea } from '@/components/ui/textarea'

interface Row {
  id: string
  created_at: string
  user_name: string
  company_id: string | null
  company_name: string
  legal_form: string | null
  pkd_main: string | null
  text: string
  quote: string | null
  kind: 'wish' | 'need' | 'problem' | 'help'
  source: 'context' | 'asked'
  status: 'new' | 'planned' | 'done' | 'rejected' | 'withdrawn'
  solution: string | null
  admin_note: string | null
  notified_at: string | null
}

const KIND: Record<Row['kind'], string> = {
  wish: 'Nowa funkcja',
  need: 'Usługa / potrzeba',
  problem: 'Problem',
  help: 'Potrzebuje pomocy',
}
const STATUS: Record<Row['status'], string> = {
  new: 'Nowa',
  planned: 'Planujemy',
  done: 'Zrobione',
  rejected: 'Odrzucona',
  withdrawn: 'Wycofana przez osobę',
}
const fmt = (s: string) =>
  new Date(s).toLocaleString(APP_LOCALE, {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })

/** Superadmin: życzenia i potrzeby, które MiSKa wyłapała z rozmów albo zebrała, pytając sama. */
export default function SuggestionsPage() {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [status, setStatus] = useState<'open' | Row['status'] | 'all'>('open')
  const [edit, setEdit] = useState<Record<string, { solution: string; admin_note: string }>>({})
  const [saving, setSaving] = useState<string | null>(null)

  const load = useCallback(async () => {
    setError(null)
    setRows(null)
    try {
      const res = await fetch('/api/nimda/sugestie', { cache: 'no-store' })
      const json = await res.json().catch(() => ({}))
      if (!res.ok || !json.success) throw new Error(json.error || 'Nie udało się pobrać sugestii')
      setRows(json.suggestions)
    } catch (e) {
      setError((e as Error).message)
      setRows([])
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase()
    return (rows ?? []).filter(
      r =>
        (status === 'all' ||
          (status === 'open' ? r.status === 'new' || r.status === 'planned' : r.status === status)) &&
        (!t ||
          [r.user_name, r.company_name, r.text, r.quote, r.pkd_main].some(v => (v ?? '').toLowerCase().includes(t))),
    )
  }, [rows, q, status])

  const save = async (r: Row, next: Row['status']) => {
    const e = edit[r.id] ?? { solution: r.solution ?? '', admin_note: r.admin_note ?? '' }
    if (next === 'done' && !e.solution.trim())
      return toast.error('Wpisz rozwiązanie – osoba dostanie je w okienku MiSKi.')
    setSaving(r.id)
    try {
      const res = await fetch('/api/nimda/sugestie', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: r.id, status: next, ...e }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok || !json.success) throw new Error(json.error || `HTTP ${res.status}`)
      toast.success(json.notified ? 'Zapisane – osoba dostała wiadomość od MiSKi' : 'Zapisane')
      setRows(l =>
        (l ?? []).map(x =>
          x.id === r.id
            ? {
                ...x,
                status: next,
                solution: e.solution || null,
                admin_note: e.admin_note || null,
                notified_at: json.notified ? new Date().toISOString() : x.notified_at,
              }
            : x,
        ),
      )
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setSaving(null)
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 text-zinc-100 md:p-8">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <Link href="/nimda" className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-400 hover:text-zinc-200">
            <ArrowLeft className="h-4 w-4" /> Panel
          </Link>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-white">
            <Lightbulb className="h-6 w-6 text-amber-300" /> Sugestie użytkowników
          </h1>
          <p className="text-sm text-zinc-400">
            Czego brakuje ludziom – MiSKa wyłapuje to z rozmów („fajnie by było…”) i co jakiś czas sama pyta. Wpisz
            rozwiązanie i kliknij „Zrobione” – osoba dostanie je w okienku MiSKi.
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={() => void load()}>
          <RefreshCw className="mr-1 h-4 w-4" /> Odśwież
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Input
          placeholder="Szukaj: osoba, firma, PKD, treść"
          value={q}
          onChange={e => setQ(e.target.value)}
          className="max-w-sm border-zinc-800 bg-zinc-950 text-white"
        />
        {(['open', 'new', 'planned', 'done', 'rejected', 'all'] as const).map(s => (
          <Button key={s} size="sm" variant={status === s ? 'default' : 'outline'} onClick={() => setStatus(s)}>
            {s === 'open' ? 'Do zrobienia' : s === 'all' ? 'Wszystkie' : STATUS[s]}
          </Button>
        ))}
      </div>
      {error && <p className="text-sm text-red-400">{error}</p>}

      {!rows ? (
        <Loader2 className="h-5 w-5 animate-spin text-zinc-400" />
      ) : filtered.length === 0 ? (
        <p className="text-sm text-zinc-400">Brak sugestii.</p>
      ) : (
        <div className="space-y-2">
          {filtered.map(r => {
            const e = edit[r.id] ?? { solution: r.solution ?? '', admin_note: r.admin_note ?? '' }
            const set = (p: Partial<typeof e>) => setEdit(m => ({ ...m, [r.id]: { ...e, ...p } }))
            return (
              <Card key={r.id} className="border-zinc-800 bg-zinc-900">
                <CardContent className="space-y-2 p-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2 text-zinc-400">
                    <span className="text-zinc-300">{fmt(r.created_at)}</span>
                    <span>·</span>
                    <span className="text-zinc-200">{r.user_name}</span>
                    <span>·</span>
                    <span>{r.company_name}</span>
                    {(r.legal_form || r.pkd_main) && (
                      <span className="text-zinc-400">
                        ({[r.legal_form, r.pkd_main && `PKD ${r.pkd_main}`].filter(Boolean).join(', ')})
                      </span>
                    )}
                    <Badge variant="outline" className="border-zinc-700 text-zinc-300">
                      {KIND[r.kind] ?? r.kind}
                    </Badge>
                    <Badge variant="outline" className="border-zinc-700 text-zinc-400">
                      {r.source === 'asked' ? 'MiSKa zapytała' : 'z rozmowy'}
                    </Badge>
                    <Badge
                      className={
                        r.status === 'done' ? 'bg-emerald-700' : r.status === 'new' ? 'bg-amber-700' : 'bg-zinc-700'
                      }
                    >
                      {STATUS[r.status]}
                    </Badge>
                  </div>
                  <p className="text-base text-white">{r.text}</p>
                  {r.quote && <p className="text-xs italic text-zinc-400">„{r.quote}”</p>}
                  {r.status !== 'withdrawn' && (
                    <div className="grid gap-2 md:grid-cols-2">
                      <Textarea
                        rows={2}
                        placeholder="Rozwiązanie dla tej firmy (osoba je zobaczy)"
                        value={e.solution}
                        onChange={ev => set({ solution: ev.target.value })}
                        className="border-zinc-800 bg-zinc-950 text-white"
                      />
                      <Textarea
                        rows={2}
                        placeholder="Notatka wewnętrzna"
                        value={e.admin_note}
                        onChange={ev => set({ admin_note: ev.target.value })}
                        className="border-zinc-800 bg-zinc-950 text-white"
                      />
                    </div>
                  )}
                  {r.status !== 'withdrawn' && (
                    <div className="flex flex-wrap gap-2">
                      {(['planned', 'done', 'rejected', 'new'] as const).map(s => (
                        <Button
                          key={s}
                          size="sm"
                          variant={r.status === s ? 'default' : 'outline'}
                          disabled={saving === r.id}
                          onClick={() => void save(r, s)}
                        >
                          {STATUS[s]}
                        </Button>
                      ))}
                      {r.notified_at && (
                        <span className="self-center text-xs text-emerald-400">
                          Osoba powiadomiona {fmt(r.notified_at)}
                        </span>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}
    </div>
  )
}
