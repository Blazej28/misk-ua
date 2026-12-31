'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { RecordLoading } from '@/components/ui/record-loading'
import { PrintPdfButtons } from '@/components/invoicing/print-pdf-buttons'
import { api } from '@/lib/http/client'
import { useApp } from '@/lib/context'
import { GROUP_LABEL, REENROL, noticeText, type ReenrolGroup } from '@/lib/hr/ppk-reenrol'
import { todayInCountry } from '@/lib/today'

interface Row {
  id: string
  name: string
  contract_type: string | null
  group: ReenrolGroup
}

const fmt = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`
const TONE: Record<ReenrolGroup, 'default' | 'secondary' | 'outline' | 'destructive'> = {
  auto: 'default',
  on_request: 'secondary',
  excluded: 'outline',
  unknown: 'destructive',
}

export default function PpkReenrolPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const [data, setData] = useState<{ rows: Row[]; saving: number } | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [place, setPlace] = useState('')
  const [date, setDate] = useState(todayInCountry())
  const sheet = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!companyId) return
    api<{ rows: Row[]; saving: number }>(`/api/hr/ppk-autozapis?companyId=${companyId}`)
      .then(d => {
        setData(d)
        setPicked(new Set(d.rows.filter(r => r.group === 'auto' || r.group === 'on_request').map(r => r.id)))
      })
      .catch(e => setLoadError((e as Error).message))
  }, [companyId])

  const letters = useMemo(
    () => (data?.rows ?? []).filter(r => picked.has(r.id) && (r.group === 'auto' || r.group === 'on_request')),
    [data, picked],
  )
  if (!companyId) return <p className="p-6 text-sm text-muted-foreground">Wybierz firmę.</p>
  if (!data) return <RecordLoading error={loadError} />
  const company = activeCompany?.name ?? 'Pracodawca'

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Autozapis do PPK 2027</h1>
        <p className="text-sm text-muted-foreground">
          Co 4 lata pracodawca wznawia wpłaty do PPK osobom, które z nich zrezygnowały. Teraz to 1 kwietnia 2027 r.
          (kolejny raz w {REENROL.next} r.).
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Terminy</CardTitle>
        </CardHeader>
        <CardContent className="space-y-1 text-sm">
          <p>
            <b>do {fmt(REENROL.infoBy)}</b> (ustawowo do {fmt(REENROL.infoLegalBy)}, to niedziela) – pisemna informacja
            dla każdej osoby, która zrezygnowała z wpłat,
          </p>
          <p>
            <b>od {fmt(REENROL.newResignFrom)}</b> – stare deklaracje rezygnacji tracą moc; nowe można składać dopiero
            od tego dnia,
          </p>
          <p>
            <b>od {fmt(REENROL.restartFrom)}</b> – wpłaty od wynagrodzeń wypłacanych od tego dnia (w kartotece
            pracownika zaznacz „Uczestniczy w PPK” u osób, które nie złożyły nowej rezygnacji),
          </p>
          <p>
            <b>do {fmt(REENROL.transferBy)}</b> – przekazanie wpłat do instytucji finansowej.
          </p>
          <p className="text-xs text-muted-foreground">
            Za brak wpłat grozi grzywna od 1 000 грн, za namawianie do rezygnacji – do 1,5% funduszu wynagrodzeń.
          </p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Osoby bez wpłat do PPK ({data.rows.length})</CardTitle>
          <CardDescription>
            Pracownicy, którzy w kartotece nie mają zaznaczonego „Uczestniczy w PPK” ({data.saving} os. oszczędza).
            Odznacz osoby, które nigdy nie złożyły rezygnacji (np. zatrudnione krócej niż 3 miesiące) – ich autozapis
            nie dotyczy.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10" />
                <TableHead>Pracownik</TableHead>
                <TableHead>Autozapis</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.rows.map(r => (
                <TableRow key={r.id}>
                  <TableCell>
                    <Checkbox
                      aria-label={`Zaznacz: ${r.name}`}
                      disabled={r.group === 'excluded' || r.group === 'unknown'}
                      checked={picked.has(r.id)}
                      onCheckedChange={v => {
                        const n = new Set(picked)
                        if (v) n.add(r.id)
                        else n.delete(r.id)
                        setPicked(n)
                      }}
                    />
                  </TableCell>
                  <TableCell>{r.name}</TableCell>
                  <TableCell>
                    <Badge variant={TONE[r.group]}>{GROUP_LABEL[r.group]}</Badge>
                  </TableCell>
                </TableRow>
              ))}
              {!data.rows.length && (
                <TableRow>
                  <TableCell colSpan={3} className="text-muted-foreground">
                    Wszyscy pracownicy oszczędzają w PPK – autozapis nikogo nie dotyczy.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      {letters.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Informacje dla pracowników ({letters.length})</CardTitle>
            <CardDescription>Jedna strona na osobę, z miejscem na podpis potwierdzający odbiór.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid max-w-md grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label>Miejscowość</Label>
                <Input aria-label="Miejscowość" value={place} onChange={e => setPlace(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label>Data</Label>
                <Input aria-label="Data" type="date" value={date} onChange={e => setDate(e.target.value)} />
              </div>
            </div>
            <PrintPdfButtons target={sheet} fileName="informacja-autozapis-PPK-2027" />
            <div ref={sheet}>
              {letters.map(r => (
                <div
                  key={r.id}
                  className="invoice-sheet mx-auto mb-6 max-w-[210mm] whitespace-pre-line bg-white p-10 text-sm text-black"
                  style={{ breakAfter: 'page' }}
                >
                  <p className="text-right">
                    {place ? `${place}, ` : ''}
                    {fmt(date)}
                  </p>
                  <p className="mt-2 font-semibold">{company}</p>
                  <h2 className="my-6 text-center text-base font-bold">
                    Informacja o ponownym dokonywaniu wpłat do PPK
                  </h2>
                  <p>{noticeText({ company, employee: r.name, group: r.group })}</p>
                  <p className="mt-10">Z poważaniem</p>
                  <div className="mt-16 flex justify-between text-xs">
                    <span className="border-t border-black pt-1">podpis pracodawcy</span>
                    <span className="border-t border-black pt-1">data i podpis pracownika (otrzymałem/am)</span>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
