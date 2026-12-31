'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import {
  ArrowLeft,
  Check,
  HelpCircle,
  Loader2,
  Mail,
  MessagesSquare,
  Moon,
  Phone,
  RefreshCw,
  Undo2,
  UserPlus,
} from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'

interface Lead {
  id: string
  session_id: string | null
  name: string | null
  email: string | null
  phone: string | null
  message: string | null
  page: string | null
  after_hours: boolean
  status: 'new' | 'contacted' | 'closed'
  note: string | null
  notified: boolean
  created_at: string
}
interface Msg {
  id: string
  question: string
  answer: string | null
  sources: string[]
  answered: boolean
  error: string | null
  created_at: string
}
interface Conversation {
  session_id: string
  page: string | null
  started: string
  hasLead: boolean
  items: Msg[]
}
interface Unanswered {
  norm: string
  question: string
  count: number
  last: string
  reviewed: boolean
}
interface Stats {
  questions: number
  sessions: number
  unanswered: number
  errors: number
  leads: number
  newLeads: number
  tokens: number
}

const TABS = [
  { key: 'leads', label: 'Kontakty' },
  { key: 'unanswered', label: 'Pytania bez odpowiedzi' },
  { key: 'conversations', label: 'Rozmowy' },
] as const

const STATUS: Record<Lead['status'], { label: string; cls: string }> = {
  new: { label: 'Nowy', cls: 'border-amber-500/50 text-amber-400' },
  contacted: { label: 'Skontaktowano', cls: 'border-sky-500/50 text-sky-400' },
  closed: { label: 'Zamknięty', cls: 'border-zinc-600 text-zinc-400' },
}

const fmt = (d: string) => new Date(d).toLocaleString(APP_LOCALE, { dateStyle: 'short', timeStyle: 'short' })

export default function VisitorChatAdminPage() {
  const [tab, setTab] = useState<(typeof TABS)[number]['key']>('leads')
  const [days, setDays] = useState(30)
  const [stats, setStats] = useState<Stats | null>(null)
  const [leads, setLeads] = useState<Lead[]>([])
  const [unanswered, setUnanswered] = useState<Unanswered[]>([])
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const r = await fetch(`/api/nimda/visitor-chat?days=${days}`, { cache: 'no-store' })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'Błąd')
      setStats(d.stats)
      setLeads(d.leads)
      setUnanswered(d.unanswered)
      setConversations(d.conversations)
      setError(null)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [days])

  useEffect(() => {
    load()
  }, [load])

  const patch = async (body: Record<string, unknown>) => {
    const r = await fetch('/api/nimda/visitor-chat', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (!r.ok) return toast.error('Nie udało się zapisać')
    load()
  }

  const showConversation = (sessionId: string | null) => {
    if (!sessionId) return
    setTab('conversations')
    setTimeout(
      () => document.getElementById(`s-${sessionId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
      50,
    )
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 text-zinc-100 md:p-8">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <Link href="/nimda" className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-400 hover:text-zinc-200">
            <ArrowLeft className="h-4 w-4" /> Panel
          </Link>
          <h1 className="text-2xl font-bold">Czat MiSKa na stronie</h1>
          <p className="text-sm text-zinc-400">
            Kontakty zostawione przez gości, pytania, na które MiSKa nie znała odpowiedzi, i rozmowy.
          </p>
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
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
          {[
            ['Rozmowy', stats.sessions, ''],
            ['Pytania', stats.questions, ''],
            ['Nowe kontakty', stats.newLeads, 'text-amber-400'],
            ['Kontakty razem', stats.leads, 'text-emerald-400'],
            ['Bez odpowiedzi', stats.unanswered, 'text-amber-400'],
            ['Błędy', stats.errors, 'text-red-400'],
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

      <div className="flex flex-wrap gap-2">
        {TABS.map(t => (
          <Button
            key={t.key}
            size="sm"
            variant={tab === t.key ? 'default' : 'outline'}
            className={tab === t.key ? '' : 'border-zinc-700 bg-zinc-900'}
            onClick={() => setTab(t.key)}
          >
            {t.label}
            {t.key === 'leads' && stats?.newLeads ? (
              <span className="ml-2 rounded-full bg-amber-500 px-1.5 text-xs text-black">{stats.newLeads}</span>
            ) : null}
          </Button>
        ))}
      </div>

      {loading ? (
        <div className="flex justify-center py-10">
          <Loader2 className="h-6 w-6 animate-spin text-zinc-400" />
        </div>
      ) : error ? (
        <p className="py-8 text-center text-sm text-zinc-400">{error}</p>
      ) : tab === 'leads' ? (
        leads.length === 0 ? (
          <p className="py-8 text-center text-sm text-zinc-400">Brak kontaktów w tym okresie.</p>
        ) : (
          <div className="space-y-3">
            {leads.map(l => (
              <Card key={l.id} className="border-zinc-800 bg-zinc-900">
                <CardContent className="space-y-2 p-4 text-sm">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                    <span>{fmt(l.created_at)}</span>
                    {l.page && <span>· {l.page}</span>}
                    <Badge variant="outline" className={STATUS[l.status].cls}>
                      {STATUS[l.status].label}
                    </Badge>
                    {l.after_hours && (
                      <Badge variant="outline" className="border-violet-500/50 text-violet-300">
                        <Moon className="mr-1 h-3 w-3" /> po godzinach
                      </Badge>
                    )}
                    {!l.notified && <span className="text-zinc-400">(bez powiadomienia e-mail)</span>}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
                    <span className="flex items-center gap-1.5 font-medium text-white">
                      <UserPlus className="h-4 w-4 text-zinc-400" />
                      {l.name || 'Bez imienia'}
                    </span>
                    {l.phone && (
                      <a href={`tel:${l.phone}`} className="flex items-center gap-1.5 text-sky-400 hover:underline">
                        <Phone className="h-4 w-4" />
                        {l.phone}
                      </a>
                    )}
                    {l.email && (
                      <a href={`mailto:${l.email}`} className="flex items-center gap-1.5 text-sky-400 hover:underline">
                        <Mail className="h-4 w-4" />
                        {l.email}
                      </a>
                    )}
                  </div>
                  {l.message && <p className="whitespace-pre-wrap text-zinc-300">{l.message}</p>}
                  <div className="flex flex-wrap gap-2 pt-1">
                    {l.status !== 'contacted' && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="border-zinc-700 bg-zinc-900"
                        onClick={() => patch({ leadId: l.id, status: 'contacted' })}
                      >
                        <Check className="mr-1 h-4 w-4" /> Skontaktowano
                      </Button>
                    )}
                    {l.status !== 'closed' && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="border-zinc-700 bg-zinc-900"
                        onClick={() => patch({ leadId: l.id, status: 'closed' })}
                      >
                        Zamknij
                      </Button>
                    )}
                    {l.status !== 'new' && (
                      <Button size="sm" variant="ghost" onClick={() => patch({ leadId: l.id, status: 'new' })}>
                        <Undo2 className="mr-1 h-4 w-4" /> Nowy
                      </Button>
                    )}
                    {l.session_id && (
                      <Button size="sm" variant="ghost" onClick={() => showConversation(l.session_id)}>
                        <MessagesSquare className="mr-1 h-4 w-4" /> Rozmowa
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )
      ) : tab === 'unanswered' ? (
        unanswered.length === 0 ? (
          <p className="py-8 text-center text-sm text-zinc-400">
            MiSKa odpowiedziała na wszystkie pytania w tym okresie.
          </p>
        ) : (
          <div className="space-y-2">
            <p className="text-xs text-zinc-400">
              Pytania pogrupowane po treści, najczęstsze na górze. Odpowiedź warto dopisać do wiedzy czatu
              (lib/visitor-chat/knowledge.ts), a potem oznaczyć jako sprawdzone.
            </p>
            {unanswered.map(u => (
              <Card key={u.norm} className={`border-zinc-800 bg-zinc-900 ${u.reviewed ? 'opacity-60' : ''}`}>
                <CardContent className="flex items-center justify-between gap-3 p-3 text-sm">
                  <div className="flex min-w-0 items-start gap-2">
                    <HelpCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                    <div className="min-w-0">
                      <p className="text-zinc-100">{u.question}</p>
                      <p className="text-xs text-zinc-400">
                        {u.count}× · ostatnio {fmt(u.last)}
                      </p>
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    className="shrink-0 border-zinc-700 bg-zinc-900"
                    onClick={() => patch({ questionNorm: u.norm, reviewed: !u.reviewed })}
                  >
                    {u.reviewed ? (
                      <>
                        <Undo2 className="mr-1 h-4 w-4" /> Cofnij
                      </>
                    ) : (
                      <>
                        <Check className="mr-1 h-4 w-4" /> Sprawdzone
                      </>
                    )}
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>
        )
      ) : conversations.length === 0 ? (
        <p className="py-8 text-center text-sm text-zinc-400">Brak rozmów w tym okresie.</p>
      ) : (
        <div className="space-y-3">
          {conversations.map(c => (
            <Card key={c.session_id} id={`s-${c.session_id}`} className="scroll-mt-4 border-zinc-800 bg-zinc-900">
              <CardContent className="space-y-3 p-4 text-sm">
                <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                  <span>{fmt(c.started)}</span>
                  {c.page && <span>· {c.page}</span>}
                  <span>· {c.items.length} pyt.</span>
                  {c.hasLead && (
                    <Badge variant="outline" className="border-emerald-500/50 text-emerald-400">
                      zostawił kontakt
                    </Badge>
                  )}
                </div>
                {c.items.map(m => (
                  <div key={m.id} className="space-y-1">
                    <p className="font-medium text-white">{m.question}</p>
                    {m.error ? (
                      <p className="text-red-400">Błąd: {m.error}</p>
                    ) : (
                      <p className={`whitespace-pre-wrap ${m.answered ? 'text-zinc-300' : 'text-amber-300'}`}>
                        {m.answer ?? '…'}
                      </p>
                    )}
                    {m.sources?.length > 0 && <p className="text-xs text-zinc-400">Źródła: {m.sources.join(', ')}</p>}
                  </div>
                ))}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
