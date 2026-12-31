'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import {
  Archive,
  AlertTriangle,
  ArrowLeft,
  Loader2,
  MessageSquareText,
  RefreshCw,
  Search,
  Send,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Undo2,
} from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { KnowledgeGaps } from '@/components/nimda/knowledge-gaps'
import type { GapGroup } from '@/lib/si-msk/knowledge-gaps-core'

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
  open_questions: number
  open_gaps?: number
  replied: number
  archived: number
  answered: number
  unanswered: number
  forwarded_admin: number
  forwarded_accountant: number
  accountant_replied: number
  accountant_open: number
  proposal_accepted: number
  proposal_edited: number
  proposal_rejected: number
  late_down: number
  voice_messages?: number
  voice_failed?: number
  voice_input_tokens?: number
  voice_output_tokens?: number
  voice_mb?: number
  by_topic: Record<'ksiegowa' | 'program' | 'inne' | 'nieodpowiednie', number>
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
  channel: 'app' | 'whatsapp' | null
  escalated_at: string | null
  admin_reply: string | null
  admin_replied_at: string | null
  reply_delivery: {
    app: boolean
    email: boolean
    whatsapp: 'sent' | 'queued' | 'window_closed' | 'failed' | null
  } | null
  rating_source: string | null
  topic: string | null
  proposal: string | null
  forwarded_at: string | null
  accountant_reply: string | null
  accountant_replied_at: string | null
  proposal_verdict: 'accepted' | 'edited' | 'rejected' | null
  companies: { name: string } | null
  users: { name: string | null; email: string | null } | null
}

const FILTERS = [
  { key: 'gaps', label: 'MiSKa nie wiedziała' },
  { key: 'questions', label: 'Pytania do administracji' },
  { key: 'accountant', label: 'Przekazane księgowej' },
  { key: 'late_down', label: 'Błąd zgłoszony później' },
  { key: 'replied', label: 'Odpowiedziane' },
  { key: 'issues', label: 'Do sprawdzenia' },
  { key: 'down', label: 'Łapka w dół' },
  { key: 'commented', label: 'Z komentarzem' },
  { key: 'flagged', label: 'Zgłoszenia automatyczne' },
  { key: 'up', label: 'Łapka w górę' },
  { key: 'archived', label: 'Archiwum' },
  { key: 'all', label: 'Wszystkie' },
] as const

const TOPIC: Record<string, string> = {
  ksiegowa: 'Do księgowej',
  program: 'Obsługa programu',
  inne: 'Inne / bez związku',
  nieodpowiednie: 'Nieodpowiednie',
}

const VERDICT: Record<string, string> = {
  accepted: 'propozycja MiSKi wysłana bez zmian',
  edited: 'propozycja MiSKi poprawiona',
  rejected: 'propozycja MiSKi błędna',
}

const REASON: Record<string, string> = {
  no_data: 'Nie pobrano danych',
  unknown: 'MiSKa nie wiedziała',
  error: 'Błąd MiSKi',
}

export default function SiMskAdminPage() {
  const [filter, setFilter] = useState<string>('gaps')
  const [replies, setReplies] = useState<Record<string, string>>({})
  const [sending, setSending] = useState<string | null>(null)
  /** Zapamiętanie odpowiedzi w bazie wiedzy MiSKi: dla wszystkich firm (domyślnie), tylko tej firmy albo wcale */
  const [remember, setRemember] = useState<Record<string, 'all' | 'company' | 'none'>>({})
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const [days, setDays] = useState(30)
  const [q, setQ] = useState('')
  const [stats, setStats] = useState<Stats | null>(null)
  const [items, setItems] = useState<Item[]>([])
  const [groups, setGroups] = useState<GapGroup[]>([])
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
      setGroups(d.groups ?? [])
      setError(null)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [filter, days, q])

  // Link z e-maila „Odpowiedz w panelu” otwiera konkretny widok (?filter=questions)
  useEffect(() => {
    const f = new URLSearchParams(window.location.search).get('filter')
    if (f && FILTERS.some(x => x.key === f)) setFilter(f)
  }, [])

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

  const sendReply = async (id: string) => {
    const reply = (replies[id] ?? '').trim()
    if (reply.length < 2) return toast.error('Wpisz odpowiedź')
    setSending(id)
    try {
      const r = await fetch('/api/nimda/si-msk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id,
          reply,
          remember: (remember[id] ?? 'company') === 'none' ? null : (remember[id] ?? 'company'),
        }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) return toast.error(d.error || 'Nie udało się wysłać')
      toast.success(
        `Odpowiedź wysłana: ${deliveryLabel(d.delivery)}${d.remembered ? '. MiSKa zapamiętała odpowiedź.' : ''}`,
      )
      setReplies(p => ({ ...p, [id]: '' }))
      load()
    } finally {
      setSending(null)
    }
  }

  const rememberOnly = async (id: string, scope: 'all' | 'company') => {
    setSending(id)
    try {
      const r = await fetch('/api/nimda/si-msk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, remember: scope, remember_only: true }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) return toast.error(d.error || 'Nie udało się zapamiętać')
      toast.success(
        scope === 'all'
          ? 'MiSKa zapamiętała odpowiedź dla wszystkich firm'
          : 'MiSKa zapamiętała odpowiedź dla tej firmy',
      )
    } finally {
      setSending(null)
    }
  }

  const remove = async (id: string) => {
    const r = await fetch(`/api/nimda/si-msk?id=${id}`, { method: 'DELETE' })
    setConfirmDelete(null)
    if (!r.ok) return toast.error('Nie udało się usunąć')
    toast.success('Usunięto')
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
          <h1 className="text-2xl font-bold">MiSKa: pytania, oceny i zgłoszenia</h1>
          <p className="text-sm text-zinc-400">
            Pytania, na które MiSKa nie znała odpowiedzi (Twoja odpowiedź wraca do pytającego), łapki, komentarze i
            zgłoszenia. Archiwum zostaje w statystykach.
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
          <Button variant="outline" size="sm" asChild className="border-zinc-700 bg-zinc-900">
            <Link href="/nimda/si-msk/wiedza">Wiedza MiSKi</Link>
          </Button>
          <Button variant="outline" size="sm" onClick={load} className="border-zinc-700 bg-zinc-900">
            <RefreshCw className="mr-2 h-4 w-4" /> Odśwież
          </Button>
        </div>
      </div>

      {stats && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-8">
          {[
            ['Pytania', stats.total, ''],
            ['Do odpowiedzi', stats.open_questions, 'text-sky-400'],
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

      {stats && stats.answered !== undefined && (
        <div className="space-y-2">
          <h2 className="text-sm font-semibold text-zinc-300">Nauka MiSKi (WhatsApp i aplikacja)</h2>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-6">
            {[
              ['Odpowiedziane przez MiSKę', stats.answered, 'text-emerald-400'],
              ['Nieodpowiedziane', stats.unanswered, 'text-amber-400'],
              ['Przekazane administracji', stats.forwarded_admin, 'text-sky-400'],
              ['Przekazane księgowej', stats.forwarded_accountant, 'text-sky-400'],
              ['Księgowa odpowiedziała', stats.accountant_replied, 'text-emerald-400'],
              ['Czeka na księgową', stats.accountant_open, 'text-amber-400'],
              ['Propozycja trafna', stats.proposal_accepted, 'text-emerald-400'],
              ['Propozycja poprawiona', stats.proposal_edited, 'text-amber-400'],
              ['Propozycja błędna', stats.proposal_rejected, 'text-red-400'],
              [
                'Trafność propozycji',
                pct(stats.proposal_accepted, stats.proposal_accepted + stats.proposal_edited + stats.proposal_rejected),
                '',
              ],
              ['Błąd zgłoszony później', stats.late_down, 'text-red-400'],
              ['Wiadomości głosowe (WhatsApp)', stats.voice_messages ?? 0, ''],
              ['Głosówki nieprzepisane', stats.voice_failed ?? 0, 'text-amber-400'],
              [
                'Transkrypcja: tokeny wejście / wyjście',
                `${stats.voice_input_tokens ?? 0} / ${stats.voice_output_tokens ?? 0}`,
                '',
              ],
              [
                'Tematy: księgowa / program / inne / nieodp.',
                `${stats.by_topic.ksiegowa} / ${stats.by_topic.program} / ${stats.by_topic.inne} / ${stats.by_topic.nieodpowiednie}`,
                '',
              ],
            ].map(([label, value, cls]) => (
              <Card key={label as string} className="border-zinc-800 bg-zinc-900">
                <CardContent className="p-4">
                  <div className={`text-2xl font-bold ${cls}`}>{value}</div>
                  <div className="text-xs text-zinc-400">{label}</div>
                </CardContent>
              </Card>
            ))}
          </div>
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
              {f.key === 'gaps' && stats?.open_gaps ? ` (${stats.open_gaps})` : ''}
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
          <Input
            value={q}
            onChange={e => setQ(e.target.value)}
            placeholder="Szukaj w pytaniach, odpowiedziach…"
            className="border-zinc-700 bg-zinc-900"
          />
          <Button
            type="submit"
            size="icon"
            variant="outline"
            className="border-zinc-700 bg-zinc-900"
            aria-label="Szukaj"
          >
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
      ) : filter === 'gaps' ? (
        <KnowledgeGaps groups={groups} onDone={load} />
      ) : items.length === 0 ? (
        <p className="py-8 text-center text-sm text-zinc-400">Brak pozycji w tym widoku.</p>
      ) : (
        <div className="space-y-3">
          {items.map(it => (
            <Card key={it.id} className="border-zinc-800 bg-zinc-900">
              <CardContent className="space-y-2 p-4 text-sm">
                <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                  <span>{new Date(it.created_at).toLocaleString(APP_LOCALE)}</span>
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
                  {it.channel === 'whatsapp' && (
                    <Badge variant="outline" className="border-emerald-600/50 text-emerald-400">
                      WhatsApp
                    </Badge>
                  )}
                  {it.topic && (
                    <Badge variant="outline" className="border-zinc-600 text-zinc-300">
                      {TOPIC[it.topic] ?? it.topic}
                    </Badge>
                  )}
                  {it.rating_source === 'whatsapp_late' && it.rating === -1 && (
                    <Badge variant="outline" className="border-red-500/50 text-red-400">
                      klient zgłosił błąd później
                    </Badge>
                  )}
                  {it.forwarded_at && !it.accountant_replied_at && (
                    <Badge variant="outline" className="border-sky-500/50 text-sky-400">
                      czeka na księgową
                    </Badge>
                  )}
                  {it.escalated_at && !it.admin_replied_at && (
                    <Badge variant="outline" className="border-sky-500/50 text-sky-400">
                      czeka na odpowiedź
                    </Badge>
                  )}
                  {it.reviewed_at && (
                    <Badge variant="outline" className="border-zinc-600 text-zinc-400">
                      archiwum
                    </Badge>
                  )}
                </div>
                <div>
                  <span className="text-zinc-400">Pytanie: </span>
                  <span className="whitespace-pre-wrap">{it.question}</span>
                </div>
                <div className="rounded-md bg-zinc-950/60 p-2 text-zinc-300">
                  <span className="text-zinc-400">Odpowiedź: </span>
                  <span className="whitespace-pre-wrap">{it.answer ?? '(brak – błąd)'}</span>
                </div>
                {it.flag_detail && <div className="text-xs text-amber-300/80">Powód: {it.flag_detail}</div>}
                {it.comment && (
                  <div className="flex gap-2 text-zinc-200">
                    <MessageSquareText className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
                    <span className="whitespace-pre-wrap">{it.comment}</span>
                  </div>
                )}
                {it.forwarded_at && (
                  <div className="rounded-md border border-sky-500/30 bg-sky-500/5 p-2 text-zinc-200">
                    <div>
                      <span className="text-sky-400">Propozycja MiSKi dla księgowej: </span>
                      <span className="whitespace-pre-wrap">{it.proposal ?? '–'}</span>
                    </div>
                    {it.accountant_reply && (
                      <div className="mt-1">
                        <span className="text-emerald-400">
                          Odpowiedź księgowej
                          {it.accountant_replied_at
                            ? ` (${new Date(it.accountant_replied_at).toLocaleString(APP_LOCALE)})`
                            : ''}
                          {it.proposal_verdict ? `, ${VERDICT[it.proposal_verdict]}` : ''}:{' '}
                        </span>
                        <span className="whitespace-pre-wrap">{it.accountant_reply}</span>
                      </div>
                    )}
                  </div>
                )}
                {it.admin_reply && (
                  <div className="rounded-md border border-sky-500/30 bg-sky-500/5 p-2 text-zinc-200">
                    <span className="text-sky-400">
                      Odpowiedź administracji (
                      {it.admin_replied_at ? new Date(it.admin_replied_at).toLocaleString(APP_LOCALE) : ''}):{' '}
                    </span>
                    <span className="whitespace-pre-wrap">{it.admin_reply}</span>
                    {it.reply_delivery && (
                      <div className="mt-1 text-xs text-zinc-400">Dostarczono: {deliveryLabel(it.reply_delivery)}</div>
                    )}
                    <div className="mt-1 flex flex-wrap gap-2 text-xs">
                      <button
                        type="button"
                        className="text-sky-400 hover:underline disabled:opacity-50"
                        disabled={sending === it.id}
                        onClick={() => rememberOnly(it.id, 'all')}
                      >
                        Zapamiętaj dla MiSKi (wszystkie firmy)
                      </button>
                      <button
                        type="button"
                        className="text-sky-400 hover:underline disabled:opacity-50"
                        disabled={sending === it.id}
                        onClick={() => rememberOnly(it.id, 'company')}
                      >
                        tylko ta firma
                      </button>
                    </div>
                  </div>
                )}
                {!it.admin_replied_at && it.answer !== null && (
                  <div className="space-y-2">
                    <Textarea
                      value={replies[it.id] ?? ''}
                      onChange={e => setReplies(p => ({ ...p, [it.id]: e.target.value }))}
                      placeholder={
                        it.channel === 'whatsapp'
                          ? 'Odpowiedź dla użytkownika (wróci na WhatsApp, do dzwonka i e-mailem)…'
                          : 'Odpowiedź dla użytkownika (wróci do dzwonka w aplikacji i e-mailem)…'
                      }
                      maxLength={4000}
                      rows={2}
                      className="border-zinc-700 bg-zinc-950"
                    />
                    <label className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                      MiSKa zapamięta tę odpowiedź:
                      <select
                        value={remember[it.id] ?? 'company'}
                        onChange={e =>
                          setRemember(p => ({ ...p, [it.id]: e.target.value as 'all' | 'company' | 'none' }))
                        }
                        className="h-7 rounded-md border border-zinc-700 bg-zinc-900 px-2 text-xs text-zinc-100"
                      >
                        <option value="all">dla wszystkich firm (obsługa aplikacji)</option>
                        <option value="company">tylko dla tej firmy (dane firmy)</option>
                        <option value="none">nie zapamiętuj</option>
                      </select>
                      <span>Przy następnym podobnym pytaniu odpowie sama.</span>
                    </label>
                  </div>
                )}
                <div className="flex flex-wrap justify-end gap-2">
                  {!it.admin_replied_at && it.answer !== null && (
                    <Button
                      size="sm"
                      onClick={() => sendReply(it.id)}
                      disabled={sending === it.id || (replies[it.id] ?? '').trim().length < 2}
                    >
                      {sending === it.id ? (
                        <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                      ) : (
                        <Send className="mr-1 h-4 w-4" />
                      )}{' '}
                      Odpowiedz użytkownikowi
                    </Button>
                  )}
                  {it.reviewed_at ? (
                    <Button size="sm" variant="ghost" onClick={() => markReviewed(it.id, false)}>
                      <Undo2 className="mr-1 h-4 w-4" /> Przywróć z archiwum
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      className="border-zinc-700 bg-zinc-900"
                      onClick={() => markReviewed(it.id, true)}
                    >
                      <Archive className="mr-1 h-4 w-4" /> Archiwizuj (rozpatrzone)
                    </Button>
                  )}
                  {confirmDelete === it.id ? (
                    <>
                      <span className="self-center text-xs text-red-300">
                        Usunąć na stałe? Zniknie też ze statystyk.
                      </span>
                      <Button size="sm" variant="destructive" onClick={() => remove(it.id)}>
                        Tak, usuń
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(null)}>
                        Anuluj
                      </Button>
                    </>
                  ) : (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-red-400 hover:text-red-300"
                      onClick={() => setConfirmDelete(it.id)}
                    >
                      <Trash2 className="mr-1 h-4 w-4" /> Usuń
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

function deliveryLabel(d: Item['reply_delivery'] | undefined): string {
  if (!d) return '–'
  const parts: string[] = []
  if (d.app) parts.push('dzwonek w aplikacji')
  if (d.email) parts.push('e-mail')
  if (d.whatsapp === 'sent') parts.push('WhatsApp')
  if (d.whatsapp === 'window_closed') parts.push('WhatsApp niewysłany (minęły 24 h od ostatniej wiadomości klienta)')
  if (d.whatsapp === 'queued') parts.push('WhatsApp: wysłano powiadomienie, treść dojdzie, gdy klient odpisze')
  if (d.whatsapp === 'failed') parts.push('WhatsApp: błąd wysyłki')
  return parts.join(', ') || 'nie udało się dostarczyć'
}
