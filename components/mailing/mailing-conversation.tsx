'use client'

import { useCallback, useEffect, useState } from 'react'
import { Loader2, Send } from 'lucide-react'
import { toast } from 'sonner'
import { mailApi } from '@/components/mail/mail-api'
import type { MailingAct } from '@/components/mailing/mailing-app'
import { messageLabel, type MailingMessage } from '@/components/mailing/mailing-history'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { APP_LOCALE } from '@/lib/country'

/** Cała rozmowa z jedną firmą od najstarszego maila; `reply` = można odpisać w tym samym wątku. */
export function MailingConversation({
  companyId,
  email,
  reply,
}: {
  companyId: string
  email: string
  reply?: { contactId: string; consent: boolean; act: MailingAct; busy: boolean }
}) {
  const [rows, setRows] = useState<MailingMessage[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [text, setText] = useState('')
  const load = useCallback(async () => {
    const p = new URLSearchParams({ companyId, history: '1', email })
    try {
      setRows((await mailApi<{ history: MailingMessage[] }>(`/api/poczta/mailing?${p}`)).history.reverse())
      setError(null)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [companyId, email])
  useEffect(() => void load(), [load])

  if (error) return <p className="text-sm text-destructive">{error}</p>
  if (!rows) return <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-label="Wczytywanie" />
  if (!rows.length) return <EmptyState title="Jeszcze nic nie wysłano" />
  const last = rows.filter(m => m.direction === 'in' && (m.kind === 'yes' || m.kind === 'other')).at(-1)
  return (
    <div className="space-y-4">
      <ol className="space-y-3">
        {rows.map(m => (
          <li
            key={m.id}
            className={`max-w-[90%] rounded-lg border p-3 text-sm ${m.direction === 'out' ? 'ml-auto bg-muted' : 'bg-card'}`}
          >
            <p>
              <span className="font-medium">{messageLabel(m)}</span>{' '}
              <span className="text-muted-foreground">
                {new Date(m.created_at).toLocaleString(APP_LOCALE, { dateStyle: 'short', timeStyle: 'short' })}
              </span>
            </p>
            {m.at_own_risk && <p className="text-destructive">Wysłane ponownie na własne ryzyko</p>}
            {m.error && <p className="text-destructive">{m.error}</p>}
            {(m.subject || m.body) && (
              <div className="mt-1" data-no-i18n>
                {m.subject && <p className="font-medium break-words">{m.subject}</p>}
                <p className="break-words whitespace-pre-wrap">{m.body}</p>
              </div>
            )}
          </li>
        ))}
      </ol>
      {reply && last && (
        <form
          className="space-y-2"
          onSubmit={async e => {
            e.preventDefault()
            const r = await reply.act({ action: 'reply', ids: [reply.contactId], text, seenId: last.id })
            if (r) {
              setText('')
              toast.success('Odpowiedź wysłana')
            }
            // Także po błędzie: firma mogła w tym czasie napisać coś nowego
            await load()
          }}
        >
          <Label htmlFor="mailing-reply">Odpisz</Label>
          <Textarea
            id="mailing-reply"
            rows={4}
            maxLength={10000}
            value={text}
            onChange={e => setText(e.target.value)}
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">
              {reply.consent
                ? 'Mail wyjdzie od razu, w tym samym wątku.'
                : 'Firma nie dała jeszcze zgody. Odpowiedz na pytanie, bez oferty i cen.'}
            </p>
            <Button type="submit" disabled={reply.busy || !text.trim()}>
              <Send className="mr-2 h-4 w-4" />
              Wyślij odpowiedź
            </Button>
          </div>
        </form>
      )}
    </div>
  )
}
