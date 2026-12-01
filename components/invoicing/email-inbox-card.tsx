'use client'

import { useEffect, useState } from 'react'
import { Check, Copy, Info, Mail, RefreshCw, Reply, Send } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'

interface InboxLog {
  id: string
  created_at: string
  replied_at: string | null
  from_email: string | null
  subject: string | null
  attachments: number
  saved: number
  status: string
}

const STATUS: Record<string, string> = {
  saved: 'dodano',
  processing: 'odczytuję…',
  no_attachments: 'brak PDF / zdjęć',
  error: 'nie udało się odczytać',
}

/**
 * Faktury → Zakupy → kafelek „Przekazywanie faktur z maila”: adres firmy (<token>@faktury.mojasuperksiegowa.pl),
 * „Kopiuj”, „Zmień adres” i ostatnie maile. Załączniki trafiają do Moich dokumentów i (po odczycie AI) do Zakupów.
 */
export function EmailInboxCard({ companyId }: { companyId: string }) {
  const [address, setAddress] = useState<string | null>(null)
  const [active, setActive] = useState(true)
  const [recent, setRecent] = useState<InboxLog[]>([])
  const [copied, setCopied] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [replyTo, setReplyTo] = useState<string | null>(null)
  const [replyText, setReplyText] = useState('')
  const [sending, setSending] = useState(false)

  useEffect(() => {
    fetch(`/api/documents/email-inbox?companyId=${encodeURIComponent(companyId)}`)
      .then(r => (r.ok ? r.json() : null))
      .then(j => {
        if (!j) return
        setAddress(j.address ?? null)
        setActive(!!j.active)
        setRecent(j.recent ?? [])
      })
      .catch(() => undefined)
  }, [companyId])

  if (!address) return null

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.error('Nie udało się skopiować – zaznacz adres i skopiuj ręcznie.')
    }
  }

  const regenerate = async () => {
    if (!confirm) {
      setConfirm(true)
      return
    }
    setBusy(true)
    try {
      const r = await fetch('/api/documents/email-inbox', { method: 'POST', body: JSON.stringify({ companyId }) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Nie udało się zmienić adresu.')
      setAddress(j.address)
      toast.success('Nowy adres gotowy. Stary już nie działa.')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
      setConfirm(false)
    }
  }

  const sendReply = async (row: InboxLog) => {
    setSending(true)
    try {
      const r = await fetch('/api/documents/email-inbox/reply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId, logId: row.id, text: replyText }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Nie udało się wysłać odpowiedzi.')
      toast.success(`Wysłano odpowiedź do ${row.from_email}`)
      setRecent(list => list.map(x => (x.id === row.id ? { ...x, replied_at: new Date().toISOString() } : x)))
      setReplyTo(null)
      setReplyText('')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="mb-4 rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-muted">
          <Mail className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 font-semibold">
            Przekazywanie faktur z maila
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Info className="h-4 w-4 cursor-help text-muted-foreground" aria-label="Jak to działa" />
                </TooltipTrigger>
                <TooltipContent className="max-w-xs">
                  Przekaż (prześlij dalej) maila z fakturą na ten adres albo ustaw go dostawcom jako adres do faktur. Załączniki PDF i zdjęcia trafią do
                  „Moich dokumentów”, a faktury po odczycie AI do Zakupów, do opisu. Duble są pomijane.
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </div>
          <div className="mt-1 break-all font-mono text-sm">{address}</div>
          {!active && <p className="mt-1 text-xs text-amber-600">Odbiór maili jest jeszcze uruchamiany – adres zacznie działać wkrótce.</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={copy}>
            {copied ? <Check className="mr-1.5 h-4 w-4" /> : <Copy className="mr-1.5 h-4 w-4" />}
            {copied ? 'Skopiowano' : 'Kopiuj'}
          </Button>
          <Button variant={confirm ? 'destructive' : 'ghost'} size="sm" onClick={regenerate} disabled={busy} onBlur={() => setConfirm(false)}>
            <RefreshCw className={`mr-1.5 h-4 w-4 ${busy ? 'animate-spin' : ''}`} />
            {confirm ? 'Na pewno? Stary adres przestanie działać' : 'Zmień adres'}
          </Button>
        </div>
      </div>
      {recent.length > 0 && (
        <ul className="mt-3 space-y-1 border-t pt-2 text-xs text-muted-foreground">
          {recent.map(r => (
            <li key={r.id}>
              <div className="flex flex-wrap items-center gap-x-2">
                <span>{new Date(r.created_at).toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
                <span className="truncate">{r.from_email}</span>
                {r.subject && <span className="truncate">„{r.subject}”</span>}
                <span className="font-medium text-foreground">
                  {STATUS[r.status] ?? r.status}
                  {r.status === 'saved' ? `: ${r.saved} z ${r.attachments}` : ''}
                </span>
                {r.replied_at && <span className="text-emerald-600">· odpowiedziano</span>}
                {r.from_email && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-6 px-2 text-xs"
                    onClick={() => {
                      setReplyTo(replyTo === r.id ? null : r.id)
                      setReplyText('')
                    }}
                  >
                    <Reply className="mr-1 h-3.5 w-3.5" /> Odpowiedz
                  </Button>
                )}
              </div>
              {replyTo === r.id && (
                <div className="mt-2 space-y-2 rounded-md border bg-muted/30 p-2">
                  <div>
                    Do: <span className="font-medium text-foreground">{r.from_email}</span> (odpowiedź na Twój adres e-mail)
                  </div>
                  <Textarea
                    value={replyText}
                    onChange={e => setReplyText(e.target.value)}
                    rows={4}
                    maxLength={5000}
                    placeholder="Np. Faktura jest nieczytelna, proszę o przesłanie PDF."
                    className="text-sm"
                    autoFocus
                  />
                  <div className="flex gap-2">
                    <Button size="sm" onClick={() => sendReply(r)} disabled={sending || replyText.trim().length < 2}>
                      <Send className="mr-1.5 h-4 w-4" /> {sending ? 'Wysyłam…' : 'Wyślij'}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setReplyTo(null)} disabled={sending}>
                      Anuluj
                    </Button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
