'use client'

import { useMemo, useState } from 'react'
import { Loader2, Mail, Printer } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import {
  GROUP_HINT,
  GROUP_LABEL,
  inLegalWindow,
  plDay,
  zl,
  type BalanceGroup,
  type PartyBalance,
} from '@/lib/salda/core'
import { letterUrl, saldaCall, type ConfirmationRow, type SaldaData, type StampOption } from './api'
import { StampSelect } from './stamp-select'

const GROUPS: BalanceGroup[] = ['wyslij', 'zerowe', 'zobowiazania', 'dokumenty']
const STATUS: Record<ConfirmationRow['status'], string> = {
  sent: 'wysłane',
  printed: 'wydrukowane',
  agreed: 'potwierdzone',
  disagreed: 'niezgodne',
}

/** „Wyślij do kontrahentów”: kto ma dostać prośbę o potwierdzenie salda, wysyłka e-mailem albo wydruk. */
export function SendTab({
  data,
  companyId,
  buffer,
  stamps,
  onDone,
}: {
  data: SaldaData
  companyId: string
  buffer: boolean
  stamps: StampOption[]
  onDone: () => void
}) {
  const [group, setGroup] = useState<BalanceGroup>('wyslij')
  const [emails, setEmails] = useState<Record<string, string>>({})
  const [picked, setPicked] = useState<Record<string, boolean>>({})
  const [stamp, setStamp] = useState('')
  const [progress, setProgress] = useState<string | null>(null)

  const done = useMemo(
    () => new Map(data.rows.filter(r => r.direction === 'out' && r.on_date === data.date).map(r => [r.party_key, r])),
    [data],
  )
  const lastEmail = useMemo(() => {
    const m = new Map<string, string>()
    for (const r of data.rows) if (r.email && !m.has(r.party_key)) m.set(r.party_key, r.email)
    return m
  }, [data.rows])
  const list = data.parties.filter(p => p.group === group)
  const count = (g: BalanceGroup) => data.parties.filter(p => p.group === g).length
  const emailOf = (p: PartyBalance) => emails[p.partyKey] ?? p.email ?? lastEmail.get(p.partyKey) ?? ''
  const isPicked = (p: PartyBalance) =>
    picked[p.partyKey] ?? ((p.group === 'wyslij' || p.recommended) && !done.has(p.partyKey))
  const answered = (p: PartyBalance) => ['agreed', 'disagreed'].includes(done.get(p.partyKey)?.status ?? '')
  const chosen = list.filter(p => isPicked(p) && !answered(p))
  const withEmail = chosen.filter(p => emailOf(p).trim())
  const canSend = group === 'wyslij' || group === 'zerowe' || group === 'zobowiazania'

  const sendOne = (p: PartyBalance, channel: 'email' | 'print') =>
    saldaCall<{ row: ConfirmationRow }>('/api/potwierdzenia-sald', 'POST', {
      action: 'send',
      company_id: companyId,
      date: data.date,
      buffer,
      party_key: p.partyKey,
      email: emailOf(p),
      address: p.address,
      channel,
      stamp_id: stamp || null,
    })

  const sendAll = async () => {
    let ok = 0
    const errors: string[] = []
    // Po kolei: dostawca poczty przyjmuje 2 wiadomości na sekundę, a błąd jednej nie zatrzymuje reszty
    for (const p of withEmail) {
      setProgress(`${ok + errors.length + 1} z ${withEmail.length}`)
      try {
        await sendOne(p, 'email')
        ok++
      } catch (e) {
        errors.push((e as Error).message)
      }
    }
    setProgress(null)
    setPicked({})
    if (ok) toast.success(`Wysłano potwierdzenia sald: ${ok}`)
    if (errors.length) toast.error(errors.slice(0, 3).join(' '), { duration: 15_000 })
    onDone()
  }

  const print = async (p: PartyBalance) => {
    // Okno otwieramy od razu po kliknięciu, inaczej przeglądarka je zablokuje
    const w = window.open('', '_blank')
    setProgress('pismo')
    try {
      const { row } = await sendOne(p, 'print')
      if (w) w.location.href = letterUrl(companyId, row.id)
      else toast.success('Pismo jest w rejestrze – otwórz je przyciskiem „PDF”.')
      onDone()
    } catch (e) {
      w?.close()
      toast.error((e as Error).message)
    } finally {
      setProgress(null)
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Grupa kontrahentów">
        {GROUPS.map(g => (
          <Button
            key={g}
            size="sm"
            variant={g === group ? 'default' : 'outline'}
            aria-pressed={g === group}
            onClick={() => setGroup(g)}
          >
            {GROUP_LABEL[g]} ({count(g)})
          </Button>
        ))}
      </div>
      <p className="text-sm text-muted-foreground">{GROUP_HINT[group]}</p>
      {!inLegalWindow(data.date) && (
        <p className="text-sm text-amber-700 dark:text-amber-400">
          Для річної інвентаризації звіряють сальдо станом на дату з останнього кварталу року. На іншу дату листи теж
          можна надіслати, наприклад для порядку протягом року.
        </p>
      )}

      <Card className="py-0">
        <CardContent className="overflow-x-auto p-0">
          <Table>
            <TableHeader>
              <TableRow>
                {canSend && data.canEdit && <TableHead className="w-8" />}
                <TableHead>Kontrahent</TableHead>
                <TableHead className="text-right">Należność</TableHead>
                <TableHead className="text-right">Zobowiązanie</TableHead>
                <TableHead className="text-right">Obroty w roku</TableHead>
                {canSend && <TableHead>E-mail</TableHead>}
                {canSend && <TableHead>Pismo</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.slice(0, 500).map(p => {
                const r = done.get(p.partyKey)
                return (
                  <TableRow key={p.partyKey}>
                    {canSend && data.canEdit && (
                      <TableCell>
                        <Checkbox
                          aria-label={`Wybierz: ${p.name}`}
                          disabled={answered(p)}
                          checked={isPicked(p) && !answered(p)}
                          onCheckedChange={v => setPicked(s => ({ ...s, [p.partyKey]: !!v }))}
                        />
                      </TableCell>
                    )}
                    <TableCell>
                      <div className="font-medium">{p.name}</div>
                      <div className="text-xs text-muted-foreground">
                        {p.nip ? `NIP ${p.nip}` : 'bez NIP'}
                        {p.recommended && ' · warto wysłać'}
                      </div>
                      {p.maxOverdue > 365 && (
                        <div className="text-xs text-amber-700 dark:text-amber-400">
                          Ponad rok po terminie. Jeśli należność jest sporna, nie wysyłaj pisma, tylko sprawdź
                          dokumenty.
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{p.receivable ? zl(p.receivable) : ''}</TableCell>
                    <TableCell className="text-right tabular-nums">{p.payable ? zl(p.payable) : ''}</TableCell>
                    <TableCell className="text-right tabular-nums text-muted-foreground">
                      {p.turnover ? zl(p.turnover) : ''}
                    </TableCell>
                    {canSend && (
                      <TableCell>
                        <Input
                          type="email"
                          aria-label={`E-mail: ${p.name}`}
                          className="h-8 w-56"
                          placeholder="wpisz adres"
                          disabled={!data.canEdit || answered(p)}
                          value={emailOf(p)}
                          onChange={e => setEmails(s => ({ ...s, [p.partyKey]: e.target.value }))}
                        />
                      </TableCell>
                    )}
                    {canSend && (
                      <TableCell className="whitespace-nowrap">
                        {r && (
                          <Badge variant={r.status === 'disagreed' ? 'destructive' : 'secondary'} className="mr-1">
                            {STATUS[r.status]} {plDay(r.answered_at ?? r.sent_at)}
                          </Badge>
                        )}
                        {data.canEdit && !answered(p) && (
                          <Button size="sm" variant="ghost" disabled={!!progress} onClick={() => print(p)}>
                            <Printer className="mr-1 h-4 w-4" /> Wydrukuj
                          </Button>
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                )
              })}
              {!list.length && (
                <TableRow>
                  <TableCell colSpan={7} className="py-8 text-center text-sm text-muted-foreground">
                    Nikogo w tej grupie na {plDay(data.date)}.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      {list.length > 500 && (
        <p className="text-xs text-muted-foreground">Widać 500 pierwszych z {list.length}, od największych sald.</p>
      )}

      {canSend && data.canEdit && list.length > 0 && (
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-72">
            <StampSelect stamps={stamps} value={stamp} onChange={setStamp} />
          </div>
          <Button onClick={sendAll} disabled={!withEmail.length || !!progress}>
            {progress ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Mail className="mr-2 h-4 w-4" />}
            {progress ? `Wysyłam ${progress}` : `Wyślij e-mailem (${withEmail.length})`}
          </Button>
          {chosen.length > withEmail.length && (
            <span className="pb-2 text-sm text-muted-foreground">
              Bez adresu e-mail: {chosen.length - withEmail.length}. Wpisz adres albo wydrukuj pismo.
            </span>
          )}
        </div>
      )}
    </div>
  )
}
