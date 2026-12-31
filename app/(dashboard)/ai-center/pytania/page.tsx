'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Bot, CheckCircle2, Loader2, RefreshCw, Send, ThumbsDown } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Textarea } from '@/components/ui/textarea'
import { Checkbox } from '@/components/ui/checkbox'
import { useApp } from '@/lib/context'

interface Question {
  id: string
  company_id: string
  question: string
  proposal: string | null
  created_at: string
  forwarded_at: string
  accountant_reply: string | null
  accountant_replied_at: string | null
  proposal_verdict: 'accepted' | 'edited' | 'rejected' | null
  accountant_delivery: { app: boolean; whatsapp: 'sent' | 'queued' | 'window_closed' | 'failed' | null } | null
  companies: { name: string | null } | null
  users: { name: string | null } | null
}

const VERDICT: Record<string, string> = {
  accepted: 'Propozycja MiSKi wysłana bez zmian',
  edited: 'Propozycja MiSKi poprawiona',
  rejected: 'Propozycja MiSKi błędna',
}

/**
 * Centrum AI → „Pytania do księgowej”: pytania klientów z WhatsAppa, na które MiSKa nie znała odpowiedzi.
 * Księgowa sprawdza propozycję MiSKi, poprawia ją albo pisze własną i wysyła klientowi; odpowiedź trafia też
 * do wiedzy MiSKi tej firmy, żeby przy podobnym pytaniu odpowiedziała sama.
 */
export default function AccountantQuestionsPage() {
  const { activeCompany } = useApp()
  const [status, setStatus] = useState<'open' | 'answered'>('open')
  const [items, setItems] = useState<Question[]>([])
  const [loading, setLoading] = useState(true)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [wrong, setWrong] = useState<Record<string, boolean>>({})
  const [remember, setRemember] = useState<Record<string, boolean>>({})
  const [sending, setSending] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const p = new URLSearchParams({ status })
      if (activeCompany?.id) p.set('company_id', activeCompany.id)
      const r = await fetch(`/api/ai-center/questions?${p}`, { cache: 'no-store' })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'Błąd')
      setItems(d.items ?? [])
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [status, activeCompany?.id])

  useEffect(() => {
    load()
  }, [load])

  const send = async (q: Question) => {
    const reply = (drafts[q.id] ?? q.proposal ?? '').trim()
    if (reply.length < 2) return toast.error('Wpisz odpowiedź')
    setSending(q.id)
    try {
      const r = await fetch('/api/ai-center/questions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: q.id, reply, wrong: !!wrong[q.id], remember: remember[q.id] !== false }),
      })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'Nie udało się wysłać')
      const wa = d.delivery?.whatsapp
      toast.success(
        wa === 'sent'
          ? 'Odpowiedź wysłana klientowi na WhatsAppie'
          : wa === 'queued' || wa === 'window_closed'
            ? 'Klient dostał powiadomienie – odpowiedź dojdzie, gdy odpisze na WhatsAppie'
            : 'Odpowiedź zapisana i wysłana do aplikacji klienta',
      )
      load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSending(null)
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="icon" asChild aria-label="Wróć do Centrum AI">
            <Link href="/ai-center">
              <ArrowLeft className="h-5 w-5" />
            </Link>
          </Button>
          <div>
            <h1 className="text-xl font-bold md:text-2xl">Pytania do księgowej</h1>
            <p className="text-sm text-muted-foreground">
              Pytania klientów z WhatsAppa, na które MiSKa nie znała odpowiedzi. Sprawdź jej propozycję, popraw i wyślij
              – MiSKa uczy się z Twoich odpowiedzi.
            </p>
          </div>
        </div>
        <Button variant="outline" size="sm" onClick={load}>
          <RefreshCw className="mr-2 h-4 w-4" /> Odśwież
        </Button>
      </div>

      <div className="flex gap-2">
        <Button size="sm" variant={status === 'open' ? 'default' : 'outline'} onClick={() => setStatus('open')}>
          Do odpowiedzi
        </Button>
        <Button size="sm" variant={status === 'answered' ? 'default' : 'outline'} onClick={() => setStatus('answered')}>
          Odpowiedziane
        </Button>
      </div>

      {loading ? (
        <div className="flex justify-center py-10">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : items.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">
          {status === 'open' ? 'Brak pytań czekających na odpowiedź.' : 'Brak odpowiedzianych pytań.'}
        </p>
      ) : (
        <div className="space-y-3">
          {items.map(q => (
            <Card key={q.id}>
              <CardContent className="space-y-3 p-4 text-sm">
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span>{new Date(q.forwarded_at).toLocaleString(APP_LOCALE)}</span>
                  <span>·</span>
                  <span className="font-medium text-foreground">{q.companies?.name ?? 'firma'}</span>
                  {q.users?.name && (
                    <>
                      <span>·</span>
                      <span>{q.users.name}</span>
                    </>
                  )}
                  <Badge variant="outline" className="border-emerald-600/50 text-emerald-700 dark:text-emerald-400">
                    WhatsApp
                  </Badge>
                </div>
                <div>
                  <span className="text-muted-foreground">Klient pyta: </span>
                  <span className="whitespace-pre-wrap">{q.question}</span>
                </div>

                {q.accountant_replied_at ? (
                  <div className="space-y-1 rounded-md border bg-muted/40 p-3">
                    <div className="flex items-center gap-1 text-xs text-muted-foreground">
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                      Odpowiedź wysłana {new Date(q.accountant_replied_at).toLocaleString(APP_LOCALE)}
                      {q.proposal_verdict && <span>· {VERDICT[q.proposal_verdict]}</span>}
                    </div>
                    <div className="whitespace-pre-wrap">{q.accountant_reply}</div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-center gap-1 text-xs text-muted-foreground">
                      <Bot className="h-3.5 w-3.5" />
                      {q.proposal
                        ? 'Propozycja odpowiedzi MiSKi – sprawdź i popraw, zanim wyślesz:'
                        : 'Odpowiedź dla klienta:'}
                    </div>
                    <Textarea
                      value={drafts[q.id] ?? q.proposal ?? ''}
                      onChange={e => setDrafts(p => ({ ...p, [q.id]: e.target.value }))}
                      rows={4}
                      maxLength={4000}
                      aria-label="Odpowiedź dla klienta"
                    />
                    <div className="flex flex-col gap-2 text-xs sm:flex-row sm:flex-wrap sm:items-center sm:gap-4">
                      {q.proposal && (
                        <label className="flex items-center gap-2">
                          <Checkbox
                            checked={!!wrong[q.id]}
                            onCheckedChange={v => setWrong(p => ({ ...p, [q.id]: v === true }))}
                          />
                          <ThumbsDown className="h-3.5 w-3.5 text-red-500" /> Propozycja MiSKi była błędna
                        </label>
                      )}
                      <label className="flex items-center gap-2">
                        <Checkbox
                          checked={remember[q.id] !== false}
                          onCheckedChange={v => setRemember(p => ({ ...p, [q.id]: v === true }))}
                        />
                        Zapamiętaj dla MiSKi (odpowie sama przy podobnym pytaniu w tej firmie)
                      </label>
                    </div>
                    <div className="flex justify-end">
                      <Button size="sm" onClick={() => send(q)} disabled={sending === q.id}>
                        {sending === q.id ? (
                          <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                        ) : (
                          <Send className="mr-1 h-4 w-4" />
                        )}
                        Wyślij klientowi
                      </Button>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
