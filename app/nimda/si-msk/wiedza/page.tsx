'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Loader2, Plus, Save, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { KnowledgeProposals } from '@/components/si-msk/knowledge-proposals'

interface Entry {
  id: string
  question: string
  answer: string
  company_id: string | null
  active: boolean
  created_at: string
  /** published | proposed (korekta księgowej czeka na sprawdzenie) | rejected; brak = baza bez migracji 214 */
  status?: string
  proposed_at?: string | null
  companies?: { name: string | null } | null
}

/** Baza wiedzy MiSKI: zapamiętane odpowiedzi administracji, które MiSKA czyta przy każdym pytaniu. */
export default function MiskaKnowledgePage() {
  const [items, setItems] = useState<Entry[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [edit, setEdit] = useState<Record<string, { question: string; answer: string }>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [newQ, setNewQ] = useState('')
  const [newA, setNewA] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const r = await fetch('/api/nimda/si-msk/knowledge', { cache: 'no-store' })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || 'Nie udało się wczytać')
      setItems(d.items ?? [])
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const call = async (method: string, body?: unknown, query = '') => {
    const r = await fetch(`/api/nimda/si-msk/knowledge${query}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    })
    const d = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(d.error || 'Nie udało się zapisać')
    return d
  }

  const add = async () => {
    setBusy('new')
    try {
      await call('POST', { question: newQ, answer: newA })
      toast.success('Dodano do wiedzy MiSKI (wszystkie firmy)')
      setNewQ('')
      setNewA('')
      load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const save = async (id: string, patch: Record<string, unknown>) => {
    setBusy(id)
    try {
      await call('PATCH', { id, ...patch })
      setEdit(p => {
        const { [id]: _drop, ...rest } = p
        return rest
      })
      load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const remove = async (id: string) => {
    if (!window.confirm('Usunąć ten wpis z wiedzy MiSKI?')) return
    setBusy(id)
    try {
      await call('DELETE', undefined, `?id=${id}`)
      load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const proposals = items.filter(i => i.status === 'proposed')
  const published = items.filter(i => !i.status || i.status === 'published')
  const needle = q.trim().toLowerCase()
  const shown = needle ? published.filter(i => `${i.question} ${i.answer} ${i.companies?.name ?? ''}`.toLowerCase().includes(needle)) : published

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 text-zinc-100 md:p-8">
      <div>
        <Link href="/nimda/si-msk" className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-400 hover:text-zinc-200">
          <ArrowLeft className="h-4 w-4" /> MiSKA: pytania i oceny
        </Link>
        <h1 className="text-2xl font-bold">Wiedza MiSKI</h1>
        <p className="text-sm text-zinc-400">
          Odpowiedzi administracji, które MiSKA czyta przy każdym pytaniu. Wpis „wszystkie firmy” to wiedza o obsłudze aplikacji – nie wpisuj tam danych konkretnej firmy. Najnowsze wpisy mają pierwszeństwo.
        </p>
      </div>

      <Card className="border-zinc-800 bg-zinc-900">
        <CardContent className="space-y-2 p-4">
          <div className="text-sm font-medium">Nowy wpis (wszystkie firmy)</div>
          <Input value={newQ} onChange={e => setNewQ(e.target.value)} placeholder="Pytanie, np. Jak zmienić szkic oferty w gotową ofertę?" maxLength={1000} className="border-zinc-700 bg-zinc-950" />
          <Textarea value={newA} onChange={e => setNewA(e.target.value)} placeholder="Odpowiedź" maxLength={4000} rows={3} className="border-zinc-700 bg-zinc-950" />
          <div className="flex justify-end">
            <Button size="sm" onClick={add} disabled={busy === 'new' || newQ.trim().length < 2 || newA.trim().length < 2}>
              {busy === 'new' ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Plus className="mr-1 h-4 w-4" />} Dodaj
            </Button>
          </div>
        </CardContent>
      </Card>

      <KnowledgeProposals items={proposals} onChanged={load} />

      <Input value={q} onChange={e => setQ(e.target.value)} placeholder="Szukaj w wiedzy…" className="max-w-sm border-zinc-700 bg-zinc-900" />

      {loading ? (
        <div className="flex justify-center p-10">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : error ? (
        <p className="text-red-400">{error}</p>
      ) : shown.length === 0 ? (
        <p className="text-zinc-400">Brak wpisów. Zaznacz „MiSKA zapamięta tę odpowiedź” przy odpowiedzi na pytanie albo dodaj wpis wyżej.</p>
      ) : (
        <div className="space-y-3">
          {shown.map(it => {
            const e = edit[it.id]
            return (
              <Card key={it.id} className={`border-zinc-800 bg-zinc-900 ${it.active ? '' : 'opacity-60'}`}>
                <CardContent className="space-y-2 p-4 text-sm">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                    <Badge variant="outline" className="border-zinc-600">
                      {it.company_id ? `tylko: ${it.companies?.name ?? it.company_id}` : 'wszystkie firmy'}
                    </Badge>
                    {!it.active && <Badge variant="outline">wyłączony</Badge>}
                    <span>{new Date(it.created_at).toLocaleString('pl-PL')}</span>
                  </div>
                  {e ? (
                    <>
                      <Input value={e.question} onChange={ev => setEdit(p => ({ ...p, [it.id]: { ...e, question: ev.target.value } }))} maxLength={1000} className="border-zinc-700 bg-zinc-950" />
                      <Textarea value={e.answer} onChange={ev => setEdit(p => ({ ...p, [it.id]: { ...e, answer: ev.target.value } }))} maxLength={4000} rows={4} className="border-zinc-700 bg-zinc-950" />
                    </>
                  ) : (
                    <>
                      <div className="font-medium">P: {it.question}</div>
                      <div className="whitespace-pre-wrap text-zinc-300">O: {it.answer}</div>
                    </>
                  )}
                  <div className="flex flex-wrap justify-end gap-2">
                    {e ? (
                      <Button size="sm" disabled={busy === it.id} onClick={() => save(it.id, e)}>
                        <Save className="mr-1 h-4 w-4" /> Zapisz
                      </Button>
                    ) : (
                      <Button size="sm" variant="outline" className="border-zinc-700 bg-zinc-900" onClick={() => setEdit(p => ({ ...p, [it.id]: { question: it.question, answer: it.answer } }))}>
                        Popraw
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" disabled={busy === it.id} onClick={() => save(it.id, { active: !it.active })}>
                      {it.active ? 'Wyłącz' : 'Włącz'}
                    </Button>
                    <Button size="sm" variant="ghost" className="text-red-400 hover:text-red-300" disabled={busy === it.id} onClick={() => remove(it.id)}>
                      <Trash2 className="mr-1 h-4 w-4" /> Usuń
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}
    </div>
  )
}
