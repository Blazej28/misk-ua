'use client'

import { useEffect, useState } from 'react'
import { Check, Copy, Info, Mail, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'

interface InboxLog {
  created_at: string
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
          {recent.map((r, i) => (
            <li key={i} className="flex flex-wrap gap-x-2">
              <span>{new Date(r.created_at).toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
              <span className="truncate">{r.from_email}</span>
              {r.subject && <span className="truncate">„{r.subject}”</span>}
              <span className="font-medium text-foreground">
                {STATUS[r.status] ?? r.status}
                {r.status === 'saved' ? `: ${r.saved} z ${r.attachments}` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
