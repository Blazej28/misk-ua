'use client'

import { useCallback, useEffect, useState } from 'react'
import { FileCode2, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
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
import { monthLabelLower } from '@/lib/months'
import { NFZ_BRANCHES } from '@/lib/zus/registration'
import { Checkbox } from '@/components/ui/checkbox'
import { type Row, fmtDate } from '@/components/zus-clients/zus-clients-shared'

export interface RegItem {
  key: string
  kind: 'zua' | 'zwua' | 'zza'
  date: string
  deadline: string
  name: string
  title_code: string
  source: string
  errors: string[]
  generated_at: string | null
}

export function RegistrationsDialog({ row, month, onClose }: { row: Row; month: string; onClose: () => void }) {
  const [data, setData] = useState<{ items: RegItem[]; nfz_code: string | null; warnings: string[] } | null>(null)
  const [nfz, setNfz] = useState<string | null>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())

  const load = useCallback(async () => {
    try {
      const d = await api<{ items: RegItem[]; nfz_code: string | null; warnings: string[] }>(
        `/api/office/zus/zgloszenia?company_id=${row.id}&month=${month}`,
      )
      setData(d)
      setNfz(n => n ?? d.nfz_code)
      // domyślnie zaznaczone: jeszcze nie pobrane i bez błędów
      setPicked(new Set(d.items.filter(i => !i.generated_at && !i.errors.length).map(i => i.key)))
    } catch (e) {
      toast.error((e as Error).message)
    }
  }, [row.id, month])
  useEffect(() => {
    load()
  }, [load])

  const chosen = data?.items.filter(i => picked.has(i.key)) ?? []
  const needNfz = chosen.some(i => i.kind === 'zua' || i.kind === 'zza')
  const blocked = !chosen.length || chosen.some(i => i.errors.length > 0) || (needNfz && !nfz)

  const download = async () => {
    if (nfz && nfz !== data?.nfz_code) {
      await api('/api/office/zus/zgloszenia', {
        method: 'POST',
        body: JSON.stringify({ company_id: row.id, nfz_code: nfz }),
      }).catch(() => undefined)
    }
    window.location.href = `/api/office/zus/zgloszenia?company_id=${row.id}&month=${month}&download=1&keys=${encodeURIComponent(chosen.map(i => i.key).join(','))}${nfz ? `&nfz=${nfz}` : ''}`
    setTimeout(() => load(), 1500)
  }

  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Zgłoszenia ZUA / ZWUA – {row.name}</DialogTitle>
          <DialogDescription>
            Osoby, którym w {monthLabelLower(month)} zaczęła się (ZUA) albo skończyła (ZWUA) umowa o pracę lub zlecenie
            – z Kadr. Plik KEDU zaimportujesz w ePłatniku (eZUS → Dokumenty → „Import KEDU”). Termin: 7 dni.
          </DialogDescription>
        </DialogHeader>
        {!data ? (
          <div className="flex justify-center py-8">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : !data.items.length ? (
          <p className="py-4 text-sm text-muted-foreground">
            W tym miesiącu nikomu nie zaczęła się ani nie skończyła umowa. Daty umów uzupełnisz w Kadrach.
          </p>
        ) : (
          <div className="space-y-3 text-sm">
            <div className="space-y-1">
              {data.items.map(i => (
                <label key={i.key} className="flex items-start gap-2 rounded border p-2">
                  <Checkbox
                    checked={picked.has(i.key)}
                    disabled={i.errors.length > 0}
                    onCheckedChange={v =>
                      setPicked(p => {
                        const n = new Set(p)
                        if (v) n.add(i.key)
                        else n.delete(i.key)
                        return n
                      })
                    }
                  />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">
                      {i.kind === 'zua'
                        ? 'ZUA – zgłoszenie'
                        : i.kind === 'zza'
                          ? 'ZZA – zgłoszenie do zdrowotnego'
                          : 'ZWUA – wyrejestrowanie'}
                      : {i.name || '(bez nazwiska)'}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {i.source} · kod {i.title_code} · {i.kind === 'zwua' ? 'umowa do' : 'od'} {fmtDate(i.date)} ·
                      termin {fmtDate(i.deadline)}
                      {i.generated_at && <> · pobrane {fmtDate(i.generated_at.slice(0, 10))}</>}
                    </p>
                    {i.errors.map(e => (
                      <p key={e} className="text-xs text-red-700 dark:text-red-300">
                        {e}
                      </p>
                    ))}
                  </div>
                </label>
              ))}
            </div>
            <p className="text-[11px] italic text-muted-foreground">
              Wyliczone przez aplikację: płeć i data urodzenia z PESEL, adres rozbity na ulicę i numery z Kadr,
              wyrejestrowanie od dnia po końcu umowy, termin 7 dni; student do 26 lat pominięty.
            </p>
            {data.warnings.map(w => (
              <p
                key={w}
                className="rounded bg-amber-100 p-2 text-xs text-amber-900 dark:bg-amber-500/20 dark:text-amber-100"
              >
                {w}
              </p>
            ))}
            {data.items.some(i => i.kind === 'zua' || i.kind === 'zza') && (
              <div className="space-y-1">
                <Label>Oddział NFZ (wg miejsca zamieszkania)</Label>
                <Select value={nfz ?? undefined} onValueChange={setNfz}>
                  <SelectTrigger aria-label="Oddział NFZ (wg miejsca zamieszkania)">
                    <SelectValue placeholder="Wybierz oddział" />
                  </SelectTrigger>
                  <SelectContent>
                    {NFZ_BRANCHES.map(b => (
                      <SelectItem key={b.code} value={b.code}>
                        {b.code} – {b.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
        )}
        <DialogFooter>
          <Button disabled={blocked} onClick={download}>
            <FileCode2 className="mr-2 h-4 w-4" /> Pobierz plik KEDU ({chosen.length})
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
