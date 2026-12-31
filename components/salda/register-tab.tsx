'use client'

import { useState } from 'react'
import { FileText, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { awaitingTooLong, plDay, REPLY_DAYS, theirNet, zl, type TheirSide } from '@/lib/salda/core'
import { letterUrl, saldaCall, selectCls, type ConfirmationRow, type SaldaData } from './api'

const label = (r: ConfirmationRow) =>
  r.direction === 'in'
    ? r.status === 'agreed'
      ? 'Potwierdzone przez nas'
      : 'Odpisaliśmy: niezgodne'
    : { sent: 'Czeka na odpowiedź', printed: 'Czeka na odpowiedź', agreed: 'Zgodne', disagreed: 'Niezgodne' }[r.status]
const net = (r: ConfirmationRow) => r.receivable - r.payable
const side = (v: number) => (Math.abs(v) < 0.005 ? '0,00 грн' : `${zl(v)} ${v > 0 ? 'нам' : 'їм'}`)

/** „Rejestr”: wysłane prośby z odpowiedziami i odpowiedzi na cudze prośby. */
export function RegisterTab({ data, companyId, onDone }: { data: SaldaData; companyId: string; onDone: () => void }) {
  const [diff, setDiff] = useState<ConfirmationRow | null>(null)
  const [who, setWho] = useState<TheirSide>('they_owe')
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const value = Number(amount.replace(/\s/g, '').replace(',', '.'))

  const run = async (f: () => Promise<unknown>, ok: string) => {
    setBusy(true)
    try {
      await f()
      toast.success(ok)
      setDiff(null)
      onDone()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const answer = (r: ConfirmationRow, body: Record<string, unknown>, ok: string) =>
    run(() => saldaCall(`/api/potwierdzenia-sald/${r.id}`, 'PATCH', { company_id: companyId, ...body }), ok)

  return (
    <>
      <Card className="py-0">
        <CardContent className="overflow-x-auto p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Pismo</TableHead>
                <TableHead>Kontrahent</TableHead>
                <TableHead className="text-right">Nasze saldo</TableHead>
                <TableHead>Stan</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.rows.map(r => {
                const open = r.direction === 'out' && (r.status === 'sent' || r.status === 'printed')
                const late = r.direction === 'out' && awaitingTooLong(r, data.today)
                return (
                  <TableRow key={r.id}>
                    <TableCell>
                      <div className="whitespace-nowrap font-medium">{r.number}</div>
                      <div className="text-xs text-muted-foreground">
                        {r.direction === 'out' ? 'nasza prośba' : 'odpowiedź na prośbę'}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div>{r.party_name}</div>
                      <div className="text-xs text-muted-foreground">
                        {r.party_nip ? `Код ${r.party_nip}` : 'без коду'}
                        {r.email && r.sent_at ? ` · ${r.email}` : ''}
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums">
                      <div>{side(net(r))}</div>
                      <div className="text-xs text-muted-foreground">na {plDay(r.on_date)}</div>
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={r.status === 'disagreed' ? 'destructive' : 'outline'}
                        className={r.status === 'agreed' ? 'border-emerald-300 text-emerald-700' : ''}
                      >
                        {label(r)}
                      </Badge>
                      <div className="mt-1 text-xs text-muted-foreground">
                        {open ? `wysłane ${plDay(r.sent_at)}` : plDay(r.answered_at)}
                        {late && (
                          <span className="text-amber-700 dark:text-amber-400">
                            {' '}
                            · ponad {REPLY_DAYS} dni, przypomnij
                          </span>
                        )}
                        {r.status === 'disagreed' && r.their_net != null && ` · według nich ${side(r.their_net)}`}
                      </div>
                      {r.note && <div className="max-w-xs text-xs text-muted-foreground">{r.note}</div>}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap items-center justify-end gap-1">
                        {data.canEdit && open && (
                          <>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busy}
                              onClick={() => answer(r, { status: 'agreed' }, `${r.party_name}: saldo zgodne`)}
                            >
                              Zgodne
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busy}
                              onClick={() => {
                                setDiff(r)
                                setAmount('')
                                setNote('')
                                setWho('they_owe')
                              }}
                            >
                              Niezgodne
                            </Button>
                          </>
                        )}
                        {data.canEdit && r.direction === 'out' && !open && (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={busy}
                            onClick={() => answer(r, { status: 'open' }, 'Cofnięto zapis odpowiedzi')}
                          >
                            Cofnij odpowiedź
                          </Button>
                        )}
                        <Button size="sm" variant="ghost" asChild>
                          <a href={letterUrl(companyId, r.id)} target="_blank" rel="noreferrer">
                            <FileText className="mr-1 h-4 w-4" /> PDF
                          </a>
                        </Button>
                        {data.canEdit && (
                          <Button
                            size="icon"
                            variant="ghost"
                            aria-label={`Usuń ${r.number}`}
                            title="Usuń z rejestru"
                            disabled={busy}
                            onClick={() =>
                              run(() => saldaCall(letterUrl(companyId, r.id), 'DELETE'), `Usunięto ${r.number}`)
                            }
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                )
              })}
              {!data.rows.length && (
                <TableRow>
                  <TableCell colSpan={5} className="py-8 text-center text-sm text-muted-foreground">
                    Rejestr jest pusty. Pojawią się tu wysłane pisma i Wasze odpowiedzi.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <p className="mt-2 text-xs text-muted-foreground">
        Відсутність відповіді не означає згоди. Якщо контрагент мовчить, перевірте сальдо за рахунками і виписками.
        Підписані відповіді зберігайте разом з первинними документами. Видалений запис можна відновити в Історії дій.
      </p>

      <Dialog open={!!diff} onOpenChange={o => !o && setDiff(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Saldo niezgodne</DialogTitle>
            <DialogDescription>
              {diff?.party_name}, u nas {diff ? side(net(diff)) : ''}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label className="text-xs" htmlFor="salda-who">
                Saldo według kontrahenta
              </Label>
              <select
                id="salda-who"
                className={selectCls}
                value={who}
                onChange={e => setWho(e.target.value as TheirSide)}
              >
                <option value="they_owe">on jest nam winien</option>
                <option value="we_owe">my jesteśmy mu winni</option>
                <option value="zero">zero</option>
              </select>
            </div>
            {who !== 'zero' && (
              <div>
                <Label className="text-xs" htmlFor="salda-their">
                  Kwota (грн)
                </Label>
                <Input id="salda-their" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} />
              </div>
            )}
            <div className="sm:col-span-2">
              <Label className="text-xs" htmlFor="salda-why">
                Przyczyna różnicy
              </Label>
              <Input
                id="salda-why"
                placeholder="np. brak u nich faktury FV/12/2026"
                value={note}
                onChange={e => setNote(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDiff(null)}>
              Anuluj
            </Button>
            <Button
              disabled={busy || (who !== 'zero' && !(value > 0))}
              onClick={() =>
                diff &&
                answer(diff, { status: 'disagreed', their_net: theirNet(who, value || 0), note }, 'Zapisano różnicę')
              }
            >
              Zapisz
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
