'use client'

import { useMemo, useState } from 'react'
import { Ban, History } from 'lucide-react'
import { toast } from 'sonner'
import type { MailingAct } from '@/components/mailing/mailing-app'
import { MailingConversation } from '@/components/mailing/mailing-conversation'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { APP_LOCALE } from '@/lib/country'
import { rowsFromText } from '@/lib/mailing/core'
import type { MailingState } from '@/lib/mailing/server'
import { matchesSearch } from '@/lib/search-text'

type Blocked = MailingState['blocked'][number]
const PAGE = 100

/** Adresy, do których nie wolno pisać: prośby o usunięcie, odmowy i blokady ręczne. Nie da się ich stąd usunąć. */
export function MailingBlocked({
  state,
  act,
  busy,
  companyId,
}: {
  state: MailingState
  act: MailingAct
  busy: boolean
  companyId: string
}) {
  const [q, setQ] = useState('')
  const [email, setEmail] = useState('')
  const [shown, setShown] = useState(PAGE)
  const [open, setOpen] = useState<Blocked | null>(null)
  const list = useMemo(
    () => state.blocked.filter(b => !q.trim() || matchesSearch([b.email, b.name], q)),
    [state.blocked, q],
  )
  return (
    <Card>
      <CardContent className="space-y-4 pt-6">
        <p className="max-w-3xl text-sm text-muted-foreground">
          Do tych adresów MiSK nigdy nie napisze. Gdy ktoś doda taki adres jeszcze raz, od razu trafi tutaj.
        </p>
        <div className="flex flex-wrap justify-between gap-2">
          <Input
            className="w-full sm:w-64"
            placeholder="Szukaj firmy lub adresu"
            aria-label="Szukaj firmy lub adresu"
            value={q}
            onChange={e => setQ(e.target.value)}
          />
          <form
            className="flex w-full gap-2 sm:w-auto"
            onSubmit={async e => {
              e.preventDefault()
              const rows = rowsFromText(email, null).map(r => ({ ...r, consent: 'no' }))
              if (!rows.length) {
                toast.error('Nie znalazłem adresów e-mail')
                return
              }
              if (!(await act({ action: 'import', rows }))) return
              setEmail('')
              toast.success('Adres zablokowany')
            }}
          >
            <Input
              className="sm:w-64"
              placeholder="biuro@firma.pl"
              aria-label="Adres do zablokowania"
              value={email}
              onChange={e => setEmail(e.target.value)}
            />
            <Button type="submit" variant="outline" disabled={busy || !email.trim()}>
              <Ban className="mr-2 h-4 w-4" />
              Zablokuj
            </Button>
          </form>
        </div>
        {!list.length ? (
          <EmptyState title={state.blocked.length ? 'Brak adresów dla tego wyboru' : 'Brak zablokowanych adresów'} />
        ) : (
          <ul className="divide-y rounded-lg border">
            {list.slice(0, shown).map(b => (
              <li key={b.email} className="flex items-start gap-3 p-3" data-email={b.email}>
                <Ban className="mt-1 h-4 w-4 shrink-0 text-destructive" />
                <div className="min-w-0 flex-1">
                  <p className="font-medium break-words">{b.name ?? b.email}</p>
                  {b.name && <p className="text-sm break-all text-muted-foreground">{b.email}</p>}
                  <p className="text-sm text-destructive">
                    <span>{b.byHand ? 'Zablokowany ręcznie' : 'Usunięty i zablokowany na prośbę firmy'}</span>{' '}
                    <span>{new Date(b.at).toLocaleDateString(APP_LOCALE)}</span>
                  </p>
                  {b.text && (
                    <p className="mt-1 text-sm break-words whitespace-pre-wrap text-muted-foreground" data-no-i18n>
                      „{b.text}”
                    </p>
                  )}
                </div>
                <Button size="sm" variant="ghost" onClick={() => setOpen(b)} aria-label={`Historia ${b.email}`}>
                  <History className="h-4 w-4" />
                </Button>
              </li>
            ))}
          </ul>
        )}
        {list.length > shown && (
          <Button variant="outline" onClick={() => setShown(s => s + PAGE)}>
            Pokaż więcej
          </Button>
        )}
      </CardContent>
      <Dialog open={!!open} onOpenChange={v => !v && setOpen(null)}>
        <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="break-all">{open?.name ?? open?.email}</DialogTitle>
            <DialogDescription>{open?.email}</DialogDescription>
          </DialogHeader>
          {open && <MailingConversation companyId={companyId} email={open.email} />}
        </DialogContent>
      </Dialog>
    </Card>
  )
}
