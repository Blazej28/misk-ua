'use client'

import { hasTaxIdLength } from '@/lib/country/ua/ids'
import { useMemo, useState } from 'react'
import { CheckCircle2, FileCheck2, Loader2, XCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { compareBalance, plDay, stampLines, theirNet, zl, type TheirSide } from '@/lib/salda/core'
import { letterUrl, saldaCall, selectCls, type ConfirmationRow, type SaldaData, type StampOption } from './api'
import { StampSelect } from './stamp-select'

const NEW = '__nowy'

/** „Dostałem prośbę”: porównanie salda z pisma kontrahenta z programem i odpowiedź z pieczątką weryfikacji. */
export function ReplyTab({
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
  const [q, setQ] = useState('')
  const [key, setKey] = useState('')
  const [name, setName] = useState('')
  const [nip, setNip] = useState('')
  const [side, setSide] = useState<TheirSide | ''>('')
  const [amount, setAmount] = useState('')
  const [email, setEmail] = useState('')
  const [note, setNote] = useState('')
  const [stamp, setStamp] = useState('')
  const [send, setSend] = useState(false)
  const [busy, setBusy] = useState(false)

  const party = data.parties.find(p => p.partyKey === key) ?? null
  const matches = useMemo(() => {
    const t = q.trim().toLowerCase()
    const n = t.replace(/\D/g, '')
    if (t.length < 2) return []
    return data.parties
      .filter(p => p.name.toLowerCase().includes(t) || (n.length >= 3 && (p.nip ?? '').includes(n)))
      .slice(0, 8)
  }, [q, data.parties])
  const value = Number(amount.replace(/\s/g, '').replace(',', '.'))
  const net = party?.net ?? 0
  const complete = (party || (key === NEW && name.trim())) && side && (side === 'zero' || value > 0)
  const result = complete ? compareBalance(net, theirNet(side as TheirSide, value)) : null
  const stampText =
    result &&
    stampLines({
      agreed: result.agreed,
      net,
      onDate: data.date,
      verifiedAt: data.today,
      by: 'Ty',
      number: 'nada program',
    })

  const pick = (k: string) => {
    setKey(k)
    setEmail(data.parties.find(p => p.partyKey === k)?.email ?? '')
    if (k === NEW) {
      const digits = q.replace(/\D/g, '')
      setNip(hasTaxIdLength(digits) ? digits : '')
      setName(hasTaxIdLength(digits) ? '' : q.trim())
    }
  }
  const reset = () => {
    setQ('')
    setKey('')
    setSide('')
    setAmount('')
    setNote('')
    setSend(false)
  }

  const submit = async () => {
    const w = window.open('', '_blank')
    setBusy(true)
    try {
      const r = await saldaCall<{ row: ConfirmationRow; emailError: string | null }>(
        '/api/potwierdzenia-sald',
        'POST',
        {
          action: 'reply',
          company_id: companyId,
          date: data.date,
          buffer,
          party_key: party?.partyKey ?? null,
          party_name: name,
          party_nip: nip,
          side,
          amount: side === 'zero' ? 0 : value,
          email,
          address: party?.address ?? null,
          note,
          stamp_id: stamp || null,
          send,
        },
      )
      if (w) w.location.href = letterUrl(companyId, r.row.id)
      if (r.emailError)
        toast.warning(`Odpowiedź ${r.row.number} jest gotowa, ale e-mail nie wyszedł: ${r.emailError}`, {
          duration: 15_000,
        })
      else toast.success(`Odpowiedź ${r.row.number} ${send ? 'wysłana' : 'gotowa'} i zapisana w rejestrze.`)
      reset()
      onDone()
    } catch (e) {
      w?.close()
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (!data.canEdit)
    return <p className="text-sm text-muted-foreground">Salda potwierdza właściciel, administrator albo księgowa.</p>

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Co napisał kontrahent</CardTitle>
          <CardDescription>
            Przepisz z jego pisma dzień i kwotę. Dzień ustawiasz u góry strony (teraz {plDay(data.date)}).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {!key ? (
            <div>
              <Label className="text-xs" htmlFor="salda-q">
                Kto prosi o potwierdzenie
              </Label>
              <Input id="salda-q" placeholder="Назва або код" value={q} onChange={e => setQ(e.target.value)} />
              {q.trim().length >= 2 && (
                <ul className="mt-1 divide-y rounded-md border text-sm">
                  {matches.map(p => (
                    <li key={p.partyKey}>
                      <button
                        type="button"
                        className="flex w-full justify-between gap-2 px-3 py-2 text-left hover:bg-muted"
                        onClick={() => pick(p.partyKey)}
                      >
                        <span>{p.name}</span>
                        <span className="text-muted-foreground">{p.nip ?? 'без коду'}</span>
                      </button>
                    </li>
                  ))}
                  <li>
                    <button
                      type="button"
                      className="w-full px-3 py-2 text-left text-primary hover:bg-muted"
                      onClick={() => pick(NEW)}
                    >
                      Nie ma go na liście – wpisz ręcznie
                    </button>
                  </li>
                </ul>
              )}
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm">
              <span className="font-medium">
                {party ? party.name : 'Kontrahent spoza listy'}
                {party?.nip && <span className="block text-xs font-normal text-muted-foreground">Код {party.nip}</span>}
              </span>
              <Button size="sm" variant="ghost" onClick={() => setKey('')}>
                Zmień
              </Button>
            </div>
          )}
          {key === NEW && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label className="text-xs" htmlFor="salda-name">
                  Nazwa
                </Label>
                <Input id="salda-name" value={name} onChange={e => setName(e.target.value)} />
              </div>
              <div>
                <Label className="text-xs" htmlFor="salda-nip">
                  NIP
                </Label>
                <Input id="salda-nip" value={nip} onChange={e => setNip(e.target.value)} />
              </div>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label className="text-xs" htmlFor="salda-side">
                Saldo w jego piśmie
              </Label>
              <select
                id="salda-side"
                className={selectCls}
                value={side}
                onChange={e => setSide(e.target.value as TheirSide)}
              >
                <option value="">– wybierz –</option>
                <option value="we_owe">my jesteśmy mu winni</option>
                <option value="they_owe">on jest nam winien</option>
                <option value="zero">zero, rozliczone</option>
              </select>
            </div>
            {side !== 'zero' && (
              <div>
                <Label className="text-xs" htmlFor="salda-amount">
                  Kwota z pisma (грн)
                </Label>
                <Input
                  id="salda-amount"
                  inputMode="decimal"
                  placeholder="0,00"
                  value={amount}
                  onChange={e => setAmount(e.target.value)}
                />
              </div>
            )}
          </div>
          <div>
            <Label className="text-xs" htmlFor="salda-note">
              Uwagi do odpowiedzi (nieobowiązkowe)
            </Label>
            <Textarea id="salda-note" rows={2} value={note} onChange={e => setNote(e.target.value)} />
          </div>
          <StampSelect stamps={stamps} value={stamp} onChange={setStamp} />
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={send} onCheckedChange={setSend} /> wyślij odpowiedź e-mailem
          </label>
          {send && (
            <Input
              type="email"
              aria-label="E-mail do odpowiedzi"
              placeholder="adres, z którego przyszła prośba"
              value={email}
              onChange={e => setEmail(e.target.value)}
            />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Co widzi MiSK na {plDay(data.date)}</CardTitle>
          <CardDescription>
            {data.source === 'ksiegi' ? 'Według zaksięgowanych zapisów.' : 'Według faktur i zapłat w programie.'}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {!key && <p className="text-muted-foreground">Wybierz kontrahenta, a pokażemy jego saldo i dokumenty.</p>}
          {key && (
            <>
              <p>
                {Math.abs(net) < 0.005
                  ? 'Saldo zero: nic nie jesteście sobie winni.'
                  : net > 0
                    ? 'Kontrahent jest Wam winien '
                    : 'Jesteście mu winni '}
                {Math.abs(net) >= 0.005 && <b>{zl(net)}</b>}
              </p>
              {!!party?.items.length && (
                <ul className="divide-y rounded-md border">
                  {party.items.slice(0, 12).map(i => (
                    <li key={`${i.account}|${i.doc}|${i.direction}`} className="flex justify-between gap-2 px-3 py-1.5">
                      <span>
                        {i.doc || 'nadpłata / zaliczka'}{' '}
                        <span className="text-xs text-muted-foreground">z {plDay(i.docDate)}</span>
                      </span>
                      <span className="tabular-nums">
                        {i.direction === 1 ? '' : '−'}
                        {zl(i.remaining)}
                      </span>
                    </li>
                  ))}
                  {party.items.length > 12 && (
                    <li className="px-3 py-1.5 text-muted-foreground">i jeszcze {party.items.length - 12}</li>
                  )}
                </ul>
              )}
            </>
          )}
          {result && stampText && (
            <>
              <p
                className={`flex items-center gap-2 font-medium ${result.agreed ? 'text-emerald-700' : 'text-red-700'}`}
              >
                {result.agreed ? <CheckCircle2 className="h-5 w-5" /> : <XCircle className="h-5 w-5" />}
                {result.agreed ? 'Saldo się zgadza' : `Różnica ${zl(result.diff)}`}
              </p>
              <div
                data-testid="salda-pieczatka"
                className={`mx-auto max-w-xs rounded-sm border-4 border-double p-3 text-center ${
                  result.agreed ? 'border-emerald-700 text-emerald-700' : 'border-red-700 text-red-700'
                }`}
              >
                <div className="text-xs font-semibold">{stampText.head}</div>
                <div className="my-1 font-bold">{stampText.result}</div>
                <div className="text-xs">{stampText.rows[0]}</div>
              </div>
              {!result.agreed && (
                <p className="text-muted-foreground">
                  Zanim odpiszesz, porównaj dokumenty: brakująca faktura albo niezaksięgowana zapłata to najczęstsza
                  przyczyna. Pismo poda obie kwoty i wykaz dokumentów.
                </p>
              )}
              <Button onClick={submit} disabled={busy || (send && !email.trim())}>
                {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileCheck2 className="mr-2 h-4 w-4" />}
                {result.agreed ? 'Potwierdź saldo' : 'Odpowiedz: saldo niezgodne'}
              </Button>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
