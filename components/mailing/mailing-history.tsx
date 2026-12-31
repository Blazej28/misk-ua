'use client'

import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { mailApi } from '@/components/mail/mail-api'
import { EmptyState } from '@/components/ui/empty-state'
import { APP_LOCALE } from '@/lib/country'

export interface MailingMessage {
  id: string
  email: string
  direction: 'out' | 'in'
  kind: string
  subject: string | null
  body: string | null
  status: string
  error: string | null
  at_own_risk: boolean
  user_id: string | null
  created_at: string
}

const KIND: Record<string, string> = {
  ask: 'Wysłano pytanie o zgodę',
  offer: 'Wysłano ofertę',
  yes: 'Odpowiedź: zgoda',
  no: 'Prośba o usunięcie albo odmowa. Adres zablokowany',
  other: 'Odpowiedź do przeczytania',
  auto: 'Automatyczna odpowiedź',
  bounce: 'Mail wrócił',
}

export function messageLabel(m: MailingMessage): string {
  if (m.status === 'failed') return 'Błąd wysyłki'
  if (m.status === 'sending') return 'Wysyłanie'
  if (m.kind === 'other' && m.direction === 'out') return 'Twoja odpowiedź'
  if (m.kind === 'no' && m.user_id) return 'Zablokowany ręcznie'
  return KIND[m.kind] ?? m.kind
}

/** Historia wszystkich adresów firmy; rozmowa z jedną firmą jest w mailing-conversation.tsx. */
export function MailingHistory({ companyId }: { companyId: string }) {
  const [rows, setRows] = useState<MailingMessage[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    const p = new URLSearchParams({ companyId, history: '1' })
    mailApi<{ history: MailingMessage[] }>(`/api/poczta/mailing?${p}`)
      .then(r => live && setRows(r.history))
      .catch(e => live && setError((e as Error).message))
    return () => {
      live = false
    }
  }, [companyId])

  if (error) return <p className="text-sm text-destructive">{error}</p>
  if (!rows) return <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-label="Wczytywanie" />
  if (!rows.length) return <EmptyState title="Jeszcze nic nie wysłano" />
  return (
    <ul className="divide-y rounded-lg border">
      {rows.map(m => (
        <li key={m.id} className="p-3 text-sm">
          <details>
            <summary className="cursor-pointer">
              <span className="font-medium">{messageLabel(m)}</span>{' '}
              <span className="text-muted-foreground">
                {new Date(m.created_at).toLocaleString(APP_LOCALE, { dateStyle: 'short', timeStyle: 'short' })}
              </span>
              <span className="block break-all text-muted-foreground">{m.email}</span>
              {m.at_own_risk && <span className="block text-destructive">Wysłane ponownie na własne ryzyko</span>}
              {m.error && <span className="block text-destructive">{m.error}</span>}
            </summary>
            {(m.subject || m.body) && (
              <div className="mt-2 rounded-md bg-muted p-3" data-no-i18n>
                <p className="font-medium">{m.subject}</p>
                <p className="mt-1 break-words whitespace-pre-wrap">{m.body}</p>
              </div>
            )}
          </details>
        </li>
      ))}
    </ul>
  )
}
