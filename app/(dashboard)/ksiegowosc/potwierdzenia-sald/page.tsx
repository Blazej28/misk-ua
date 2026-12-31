'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, FileCheck2, Loader2 } from 'lucide-react'
import { InfoTip } from '@/components/personal/info-tip'
import { saldaCall, type SaldaData, type StampOption } from '@/components/salda/api'
import { RegisterTab } from '@/components/salda/register-tab'
import { ReplyTab } from '@/components/salda/reply-tab'
import { SendTab } from '@/components/salda/send-tab'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useApp } from '@/lib/context'
import { awaitingTooLong } from '@/lib/salda/core'

/** Potwierdzenia sald: prośby do kontrahentów, odpowiedzi na ich prośby i rejestr. */
export default function BalanceConfirmationsPage() {
  const { activeCompany } = useApp()
  const cid = activeCompany?.id
  const [date, setDate] = useState('')
  const [buffer, setBuffer] = useState(false)
  const [data, setData] = useState<SaldaData | null>(null)
  const [stamps, setStamps] = useState<StampOption[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState('send')
  const run = useRef(0)

  const load = useCallback(async () => {
    if (!cid) return
    const mine = ++run.current
    setLoading(true)
    setError(null)
    try {
      const d = await saldaCall<SaldaData>(
        `/api/potwierdzenia-sald?company_id=${encodeURIComponent(cid)}${date ? `&date=${date}` : ''}${buffer ? '&buffer=1' : ''}`,
        'GET',
      )
      if (mine === run.current) setData(d)
    } catch (e) {
      if (mine === run.current) {
        setData(null)
        setError((e as Error).message)
      }
    } finally {
      if (mine === run.current) setLoading(false)
    }
  }, [cid, date, buffer])
  useEffect(() => {
    load()
  }, [load])
  // Inna firma: nie pokazujemy sald poprzedniej
  useEffect(() => {
    setData(null)
    setStamps([])
    if (!cid) return
    let alive = true
    fetch(`/api/stamps?companyId=${encodeURIComponent(cid)}`)
      .then(r => (r.ok ? r.json() : { stamps: [] }))
      .then(j => alive && setStamps((j.stamps ?? []).filter((s: { can_use?: boolean }) => s.can_use)))
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [cid])

  if (!cid) return <p className="p-6 text-sm text-muted-foreground">Wybierz firmę.</p>
  const waiting = (data?.rows ?? []).filter(r => r.direction === 'out' && awaitingTooLong(r, data!.today)).length
  const shared = data && { data, companyId: cid, buffer, stamps, onDone: load }

  return (
    <div className="space-y-4 p-4 md:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <Link
            href="/ksiegowosc/rozrachunki"
            className="mb-1 inline-flex items-center text-xs text-muted-foreground hover:underline"
          >
            <ArrowLeft className="mr-1 h-3 w-3" /> Rozrachunki i windykacja
          </Link>
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            <FileCheck2 className="h-6 w-6" /> Potwierdzenia sald{' '}
            <InfoTip icon="help" label="Kto musi to robić?">
              Компанії з повним обліком перед річною звітністю проводять інвентаризацію розрахунків і звіряють борги з
              контрагентами (Закон «Про бухгалтерський облік», Положення про інвентаризацію № 879). ФОП на єдиному
              податку листів надсилати не мусять, але можуть тут відповісти на запити інших.
            </InfoTip>
          </h1>
          <p className="text-sm text-muted-foreground">{activeCompany?.name}</p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <Label className="text-xs" htmlFor="salda-date">
              Saldo na dzień
            </Label>
            <Input
              id="salda-date"
              type="date"
              className="w-40"
              value={date || data?.date || ''}
              max={data?.today}
              onChange={e => e.target.value && setDate(e.target.value)}
            />
          </div>
          {data?.source === 'ksiegi' && (
            <label className="flex items-center gap-2 pb-2 text-sm">
              <Switch checked={buffer} onCheckedChange={setBuffer} /> z buforem
            </label>
          )}
          {loading && <Loader2 className="mb-2 h-5 w-5 animate-spin text-muted-foreground" />}
        </div>
      </div>

      {error && (
        <Card>
          <CardContent className="flex flex-wrap items-center gap-3 p-4 text-sm">
            {error}
            <Button size="sm" variant="outline" onClick={load}>
              Spróbuj ponownie
            </Button>
          </CardContent>
        </Card>
      )}
      {data && (data.buffered > 0 || data.undated > 0 || data.foreign > 0) && (
        <Card className="border-amber-300 bg-amber-50 dark:bg-amber-950/20">
          <CardContent className="space-y-1 p-4 text-sm">
            {data.buffered > 0 && (
              <p>
                Dowody w buforze, których saldo nie obejmuje: {data.buffered}. Zaksięguj je albo włącz „z buforem”,
                zanim wyślesz pisma.
              </p>
            )}
            {data.undated > 0 && (
              <p>
                Faktury oznaczone jako zapłacone bez daty zapłaty: {data.undated}. Liczymy je jako zapłacone w dniu
                wystawienia.
              </p>
            )}
            {data.foreign > 0 && (
              <p>
                Faktury w walucie obcej: {data.foreign}. Są przeliczone na złote (bez kursu – pominięte), więc saldo w
                walucie potwierdź osobno.
              </p>
            )}
          </CardContent>
        </Card>
      )}

      {shared && (
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList>
            <TabsTrigger value="send">Wyślij do kontrahentów</TabsTrigger>
            <TabsTrigger value="reply">Dostałem prośbę</TabsTrigger>
            <TabsTrigger value="register">Rejestr{waiting ? ` (bez odpowiedzi: ${waiting})` : ''}</TabsTrigger>
          </TabsList>
          <TabsContent value="send">
            <SendTab key={`${cid}|${data.date}`} {...shared} />
          </TabsContent>
          <TabsContent value="reply">
            <ReplyTab key={cid} {...shared} />
          </TabsContent>
          <TabsContent value="register">
            <RegisterTab data={data} companyId={cid} onDone={load} />
          </TabsContent>
        </Tabs>
      )}
    </div>
  )
}
