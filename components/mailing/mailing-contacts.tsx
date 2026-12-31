'use client'

import { useMemo, useState } from 'react'
import { Ban, History, Send, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import type { MailingAct } from '@/components/mailing/mailing-app'
import { MailingConversation } from '@/components/mailing/mailing-conversation'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { APP_LOCALE } from '@/lib/country'
import { CONTACT_STATUSES, STATUS_LABEL, addressKind } from '@/lib/mailing/core'
import type { MailingState } from '@/lib/mailing/server'
import { matchesSearch } from '@/lib/search-text'

type Contact = MailingState['contacts'][number]
const PAGE = 100
const day = (s: string) => new Date(s).toLocaleDateString(APP_LOCALE)
const HINT = {
  personal: 'Adres imienny: to dane osobowe',
  candidates: 'Skrzynka dla kandydatów do pracy',
  general: null,
  other: null,
} as const

export function MailingContacts({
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
  const [status, setStatus] = useState('all')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [shown, setShown] = useState(PAGE)
  const [risk, setRisk] = useState<Contact[] | null>(null)
  const [riskOk, setRiskOk] = useState(false)
  const [remove, setRemove] = useState<Contact[] | null>(null)
  const [block, setBlock] = useState<Contact[] | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [sourceFor, setSourceFor] = useState<Contact | null>(null)
  const [source, setSource] = useState('')

  // Zablokowane mają własną zakładkę, więc „Zaznacz wszystkie” nigdy ich nie obejmie
  const contacts = useMemo(() => state.contacts.filter(c => c.status !== 'refused'), [state.contacts])
  const open = contacts.find(c => c.id === openId) ?? null
  const list = useMemo(
    () =>
      contacts.filter(
        c =>
          (status === 'all' || (status === 'consent' ? c.consent : c.status === status)) &&
          (!q.trim() || matchesSearch([c.email, c.name, c.city, c.source], q)),
      ),
    [contacts, status, q],
  )
  // Tylko to, co widać przy tym filtrze: nie usuwamy adresów, których nie ma na ekranie
  const selected = list.filter(c => picked.has(c.id))
  const allPicked = list.length > 0 && selected.length === list.length
  const free = selected.filter(c => !c.block)
  const again = selected.filter(c => c.block?.level === 'risk')
  const inQueue = selected.filter(c => c.status === 'queued' || c.status === 'agreed')
  const toggle = (id: string, on: boolean) =>
    setPicked(p => {
      const n = new Set(p)
      if (on) n.add(id)
      else n.delete(id)
      return n
    })
  const run = async (body: Record<string, unknown>, message: (r: Record<string, unknown>) => string) => {
    const r = await act(body)
    if (!r) return
    setPicked(new Set())
    toast.success(message(r))
  }
  const queue = (contacts: Contact[], atRisk: boolean) =>
    run(
      { action: 'queue', ids: contacts.map(c => c.id), risk: atRisk },
      r => `Dodane do kolejki: ${r.queued}${state.settings.active ? '' : '. Kliknij „Uruchom”, żeby zacząć wysyłkę'}`,
    )

  return (
    <Card data-tour="mailing-lista">
      <CardContent className="space-y-4 pt-6">
        <div className="flex flex-wrap gap-2">
          <Input
            className="w-full sm:w-64"
            placeholder="Szukaj firmy lub adresu"
            aria-label="Szukaj firmy lub adresu"
            value={q}
            onChange={e => setQ(e.target.value)}
          />
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="w-full sm:w-64" aria-label="Status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Wszystkie ({contacts.length})</SelectItem>
              {contacts.some(c => c.consent) && (
                <SelectItem value="consent">Ze zgodą ({contacts.filter(c => c.consent).length})</SelectItem>
              )}
              {CONTACT_STATUSES.map(s => {
                const n = contacts.filter(c => c.status === s).length
                return n ? (
                  <SelectItem key={s} value={s}>
                    {STATUS_LABEL[s]} ({n})
                  </SelectItem>
                ) : null
              })}
            </SelectContent>
          </Select>
          <Button
            variant="outline"
            onClick={() =>
              setPicked(
                new Set(
                  list
                    .filter(c => !c.block && c.status === 'new' && !HINT[addressKind(c.email, c.city)])
                    .map(c => c.id),
                ),
              )
            }
          >
            Zaznacz nowe
          </Button>
        </div>
        {selected.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg bg-muted p-3 text-sm">
            <span className="mr-auto">Zaznaczone: {selected.length}</span>
            {free.length > 0 && (
              <Button size="sm" disabled={busy} onClick={() => queue(free, false)}>
                <Send className="mr-2 h-4 w-4" />
                Dodaj do kolejki ({free.length})
              </Button>
            )}
            {again.length > 0 && (
              <Button
                size="sm"
                variant="destructive"
                disabled={busy}
                onClick={() => {
                  setRiskOk(false)
                  setRisk(again)
                }}
              >
                Wyślij mimo to ({again.length})
              </Button>
            )}
            {inQueue.length > 0 && (
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => run({ action: 'unqueue', ids: inQueue.map(c => c.id) }, () => 'Usunięto z kolejki')}
              >
                Wycofaj z kolejki
              </Button>
            )}
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setRemove(selected)}>
              <Trash2 className="mr-2 h-4 w-4" />
              Usuń z listy
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setBlock(selected)}>
              <Ban className="mr-2 h-4 w-4" />
              Zablokuj
            </Button>
          </div>
        )}
        {list.length > 0 && (
          <label className="flex w-fit cursor-pointer items-center gap-3 px-3 text-sm font-medium">
            <Checkbox
              checked={allPicked ? true : selected.length ? 'indeterminate' : false}
              onCheckedChange={() =>
                setPicked(p => {
                  const n = new Set(p)
                  for (const c of list)
                    if (allPicked) n.delete(c.id)
                    else n.add(c.id)
                  return n
                })
              }
              aria-label="Zaznacz wszystkie"
            />
            <span>
              <span>Zaznacz wszystkie</span> <span>({list.length})</span>
            </span>
          </label>
        )}
        {!list.length ? (
          <EmptyState
            title={contacts.length ? 'Brak adresów dla tego wyboru' : 'Lista jest pusta'}
            hint={contacts.length ? undefined : 'Wgraj plik albo wklej adresy powyżej.'}
          />
        ) : (
          <ul className="divide-y rounded-lg border">
            {list.slice(0, shown).map(c => {
              const again = c.sentBefore && c.block
              const hint = HINT[addressKind(c.email, c.city)]
              return (
                <li
                  key={c.id}
                  className={`flex flex-wrap items-start gap-3 p-3 ${again ? 'bg-destructive/5' : ''}`}
                  data-email={c.email}
                >
                  <Checkbox
                    className="mt-1"
                    checked={picked.has(c.id)}
                    onCheckedChange={v => toggle(c.id, v === true)}
                    aria-label={`Zaznacz ${c.email}`}
                  />
                  <div className="min-w-0 flex-1 basis-56">
                    <p className="font-medium break-words">{c.name ?? c.email}</p>
                    <p className="text-sm break-all text-muted-foreground">
                      {[c.name ? c.email : null, c.city].filter(Boolean).join(', ')}
                    </p>
                    {hint && <p className="text-xs text-amber-700 dark:text-amber-400">{hint}</p>}
                    {c.block &&
                      (again || c.status === 'bounced' || !c.source) &&
                      !['queued', 'agreed', 'asking', 'offering'].includes(c.status) && (
                        <p className="mt-1 flex items-start gap-1 text-sm font-medium text-destructive">
                          <Ban className="mt-0.5 h-4 w-4 shrink-0" />
                          <span>
                            {c.block.reason}
                            {c.lastSentAt ? ` Ostatnio: ${day(c.lastSentAt)}.` : ''}
                          </span>
                        </p>
                      )}
                    {c.error && <p className="text-sm text-destructive">{c.error}</p>}
                  </div>
                  <button
                    type="button"
                    className="max-w-56 text-left text-sm break-words text-muted-foreground underline-offset-2 hover:underline"
                    onClick={() => {
                      setSource(c.source ?? '')
                      setSourceFor(c)
                    }}
                  >
                    {c.source ?? 'Wpisz źródło adresu'}
                  </button>
                  <div className="flex flex-col items-start gap-1">
                    <Badge variant={['bounced', 'failed'].includes(c.status) ? 'destructive' : 'secondary'}>
                      {STATUS_LABEL[c.status]}
                    </Badge>
                    {c.consent && <span className="text-xs text-muted-foreground">Jest zgoda</span>}
                  </div>
                  <Button size="sm" variant="ghost" onClick={() => setOpenId(c.id)} aria-label={`Historia ${c.email}`}>
                    <History className="h-4 w-4" />
                    {c.status === 'replied' && <span className="ml-2">Otwórz rozmowę</span>}
                  </Button>
                </li>
              )
            })}
          </ul>
        )}
        {list.length > shown && (
          <Button variant="outline" onClick={() => setShown(s => s + PAGE)}>
            Pokaż więcej
          </Button>
        )}
      </CardContent>

      <Dialog open={!!risk} onOpenChange={v => !v && setRisk(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="text-destructive">Na te adresy już pisano</DialogTitle>
            <DialogDescription>
              Kolejny mail bez odpowiedzi firmy może zostać uznany za spam. Grozi za to skarga i kara. Dotyczy adresów:{' '}
              {risk?.length}.
            </DialogDescription>
          </DialogHeader>
          <ul className="max-h-40 overflow-y-auto text-sm">
            {risk?.map(c => (
              <li key={c.id}>
                {c.email}
                {c.lastSentAt ? `, ostatnio ${day(c.lastSentAt)}` : ''}
              </li>
            ))}
          </ul>
          <label className="flex items-start gap-2 text-sm">
            <Checkbox checked={riskOk} onCheckedChange={v => setRiskOk(v === true)} />
            Wysyłam ponownie na własne ryzyko
          </label>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRisk(null)}>
              Anuluj
            </Button>
            <Button
              variant="destructive"
              disabled={!riskOk || busy}
              onClick={async () => {
                const r = risk!
                setRisk(null)
                await queue(r, true)
              }}
            >
              Wyślij mimo to
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!remove} onOpenChange={v => !v && setRemove(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Usunąć z listy?</DialogTitle>
            <DialogDescription>
              Adresy: {remove?.length}. Historia zostaje, żeby MiSK dalej ostrzegał przed drugim mailem. Jeśli firma
              poprosi potem o usunięcie, i tak trafi do zablokowanych.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRemove(null)}>
              Anuluj
            </Button>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={async () => {
                const r = remove!
                setRemove(null)
                await run({ action: 'remove', ids: r.map(c => c.id) }, () => 'Usunięto z listy')
              }}
            >
              Usuń
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!block} onOpenChange={v => !v && setBlock(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Zablokować na stałe?</DialogTitle>
            <DialogDescription>
              Adresy: {block?.length}. MiSK nigdy więcej do nich nie napisze, także gdy ktoś doda je jeszcze raz. Tego
              nie da się cofnąć.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBlock(null)}>
              Anuluj
            </Button>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={async () => {
                const b = block!
                setBlock(null)
                setOpenId(null)
                await run({ action: 'block', ids: b.map(c => c.id) }, r => `Zablokowane: ${r.blocked}`)
              }}
            >
              Zablokuj na stałe
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!sourceFor} onOpenChange={v => !v && setSourceFor(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Skąd masz ten adres?</DialogTitle>
            <DialogDescription>MiSK wpisze to w mailu, np. „Adres mam ze strony firma.pl”.</DialogDescription>
          </DialogHeader>
          <Input value={source} onChange={e => setSource(e.target.value)} aria-label="Źródło adresu" />
          <DialogFooter>
            <Button
              disabled={!source.trim() || busy}
              onClick={async () => {
                const c = sourceFor!
                setSourceFor(null)
                await run({ action: 'source', ids: [c.id], source }, () => 'Zapisano źródło adresu')
              }}
            >
              Zapisz
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!open} onOpenChange={v => !v && setOpenId(null)}>
        <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="break-all">{open?.name ?? open?.email}</DialogTitle>
            <DialogDescription>{open?.email}</DialogDescription>
          </DialogHeader>
          {open && (
            <MailingConversation
              key={open.id}
              companyId={companyId}
              email={open.email}
              reply={
                ['bounced', 'asking', 'offering'].includes(open.status)
                  ? undefined
                  : { contactId: open.id, consent: open.consent, act, busy }
              }
            />
          )}
          {open && !['asking', 'offering'].includes(open.status) && (
            <DialogFooter>
              <Button variant="outline" disabled={busy} onClick={() => setBlock([open])}>
                Zablokuj, nie pisać
              </Button>
              {open.status === 'replied' && !open.consent && (
                <Button
                  disabled={busy}
                  onClick={async () => {
                    const c = open
                    setOpenId(null)
                    await run({ action: 'decide', ids: [c.id], agreed: true }, () => 'Oferta jest w kolejce')
                  }}
                >
                  Firma się zgadza, wyślij ofertę
                </Button>
              )}
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>
    </Card>
  )
}
