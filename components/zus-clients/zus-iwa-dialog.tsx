'use client'

import { useEffect, useState } from 'react'
import { FileCode2, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { api } from '@/lib/http/client'
import { currentMonth, shiftMonth } from '@/lib/months'
import { type Row, fmtDate } from '@/components/zus-clients/zus-clients-shared'

export interface IwaPreview {
  year: number
  months: { month: string; count: number; people: string[] }[]
  average: number
  required: boolean
  reason: string
  deadline: string
  pkd: string
  owner_counted: boolean
  warnings: string[]
}

/** domyślny rok IWA: rok sprzed dwóch miesięcy (w grudniu i styczniu – bieżący lub miniony rok rozliczeniowy) */
export const iwaDefaultYear = () => Number(shiftMonth(currentMonth(), -2).slice(0, 4))

export function IwaDialog({ row, onClose }: { row: Row; onClose: () => void }) {
  const [year, setYear] = useState(iwaDefaultYear)
  const [data, setData] = useState<IwaPreview | null>(null)
  const [average, setAverage] = useState('')
  const [pkd, setPkd] = useState('')
  const [injured, setInjured] = useState('0')
  const [serious, setSerious] = useState('0')
  const [hazardous, setHazardous] = useState('0')
  const [open, setOpen] = useState(false)

  useEffect(() => {
    let live = true
    setData(null)
    api<IwaPreview>(`/api/office/zus/iwa?company_id=${row.id}&year=${year}`)
      .then(d => {
        if (!live) return
        setData(d)
        setAverage(String(d.average))
        setPkd(p => p || d.pkd)
      })
      .catch(e => toast.error((e as Error).message))
    return () => {
      live = false
    }
  }, [row.id, year])

  const pkdOk = /^\d{4}[A-Z]?$/.test(pkd.toUpperCase().replace(/[\s.]/g, ''))
  const n = (v: string) => Math.max(0, Math.round(Number(v.replace(',', '.')) || 0))
  const blocked = !data || !pkdOk || !(n(average) > 0) || n(serious) > n(injured)
  const download = () => {
    const q = new URLSearchParams({
      company_id: row.id,
      year: String(year),
      download: '1',
      pkd: pkd.toUpperCase().replace(/[\s.]/g, ''),
      average: String(n(average)),
      injured: String(n(injured)),
      serious: String(n(serious)),
      hazardous: String(n(hazardous)),
    })
    window.location.href = `/api/office/zus/iwa?${q}`
  }
  const years = [iwaDefaultYear(), iwaDefaultYear() - 1, iwaDefaultYear() - 2]

  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>ZUS IWA – {row.name}</DialogTitle>
          <DialogDescription>
            Roczna informacja o danych do ustalenia składki wypadkowej. Składa ją płatnik, który cały rok był zgłoszony
            w ZUS i zgłaszał do ubezpieczenia wypadkowego przeciętnie co najmniej 10 osób. Plik KEDU zaimportujesz w
            ePłatniku.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          <div className="flex items-center gap-2">
            <Label className="shrink-0">Rok</Label>
            <Select value={String(year)} onValueChange={v => setYear(Number(v))}>
              <SelectTrigger aria-label="Rok" className="w-28">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {years.map(y => (
                  <SelectItem key={y} value={String(y)}>
                    {y}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {data && <span className="text-xs text-muted-foreground">termin: {fmtDate(data.deadline)}</span>}
          </div>
          {!data ? (
            <div className="flex justify-center py-8">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <>
              <p
                className={`rounded p-2 text-xs ${data.required ? 'bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-100' : 'bg-muted text-muted-foreground'}`}
              >
                {data.reason}
              </p>
              <div>
                <button type="button" className="text-xs underline" onClick={() => setOpen(o => !o)}>
                  {open ? 'Ukryj' : 'Pokaż'} liczbę ubezpieczonych w miesiącach
                </button>
                {open && (
                  <div className="mt-1 grid grid-cols-3 gap-1 text-xs sm:grid-cols-4">
                    {data.months.map(m => (
                      <div key={m.month} className="rounded border p-1" title={m.people.join(', ')}>
                        <span className="text-muted-foreground">
                          {m.month.slice(5, 7)}.{m.month.slice(0, 4)}:
                        </span>{' '}
                        <b>{m.count}</b>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>Przeciętna liczba ubezpieczonych</Label>
                  <Input
                    aria-label="Przeciętna liczba ubezpieczonych"
                    inputMode="numeric"
                    value={average}
                    onChange={e => setAverage(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label>PKD przeważającej działalności (REGON)</Label>
                  <Input
                    aria-label="PKD przeważającej działalności (REGON)"
                    value={pkd}
                    onChange={e => setPkd(e.target.value)}
                    placeholder="np. 6201Z"
                    aria-invalid={!pkdOk}
                  />
                </div>
                <div className="space-y-1">
                  <Label>Poszkodowani w wypadkach przy pracy</Label>
                  <Input
                    aria-label="Poszkodowani w wypadkach przy pracy"
                    inputMode="numeric"
                    value={injured}
                    onChange={e => setInjured(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label>w tym śmiertelnych i ciężkich</Label>
                  <Input
                    aria-label="w tym śmiertelnych i ciężkich"
                    inputMode="numeric"
                    value={serious}
                    onChange={e => setSerious(e.target.value)}
                  />
                </div>
                <div className="col-span-2 space-y-1">
                  <Label>Zatrudnieni w warunkach zagrożenia na koniec roku</Label>
                  <Input
                    aria-label="Zatrudnieni w warunkach zagrożenia na koniec roku"
                    inputMode="numeric"
                    value={hazardous}
                    onChange={e => setHazardous(e.target.value)}
                  />
                </div>
              </div>
              {n(serious) > n(injured) && (
                <p className="text-xs text-red-700 dark:text-red-300">
                  Ciężkich i śmiertelnych nie może być więcej niż wszystkich poszkodowanych.
                </p>
              )}
              <p className="text-[11px] italic text-muted-foreground">
                Wyliczone przez aplikację: osoby z ubezpieczeniem wypadkowym w każdym miesiącu (każda raz)
                {data.owner_counted ? ', z właścicielem' : ''}, suma podzielona przez 12 i zaokrąglona; termin 31
                stycznia, w weekend przesunięty na poniedziałek. Wypadki liczy się wg daty wpisu do rejestru wypadków.
              </p>
              {data.warnings.map(w => (
                <p
                  key={w}
                  className="rounded bg-amber-100 p-2 text-xs text-amber-900 dark:bg-amber-500/20 dark:text-amber-100"
                >
                  {w}
                </p>
              ))}
            </>
          )}
        </div>
        <DialogFooter>
          <Button disabled={blocked} onClick={download}>
            <FileCode2 className="mr-2 h-4 w-4" /> Pobierz plik KEDU (IWA {year})
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
