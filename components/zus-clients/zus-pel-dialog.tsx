'use client'

import { useState } from 'react'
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
import { PEL_LABEL, type PelStatus } from '@/lib/zus/status'
import { type Row, PEL_NONE } from '@/components/zus-clients/zus-clients-shared'

export function PelDialog({
  row,
  onClose,
  onSave,
}: {
  row: Row
  onClose: () => void
  onSave: (v: { pel_status: PelStatus | null; pel_person: string; pel_date: string | null }) => Promise<void>
}) {
  const [status, setStatus] = useState<string>(row.pel_status ?? PEL_NONE)
  const [person, setPerson] = useState(row.pel_person ?? '')
  const [date, setDate] = useState(row.pel_date ?? '')
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Pełnomocnictwo PEL – {row.name}</DialogTitle>
          <DialogDescription>
            PEL daje osobie z biura dostęp do konta klienta w eZUS (stan rozliczeń, ePłatnik, e-ZLA). Klient składa je w
            eZUS, pocztą albo w placówce ZUS; pełnomocnikiem jest konkretna osoba.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label>Stan</Label>
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger aria-label="Stan">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={PEL_NONE}>Nie ustawiono</SelectItem>
                {(Object.keys(PEL_LABEL) as PelStatus[]).map(k => (
                  <SelectItem key={k} value={k}>
                    {PEL_LABEL[k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="pel-person">Pełnomocnik (osoba z biura)</Label>
            <Input
              id="pel-person"
              value={person}
              onChange={e => setPerson(e.target.value)}
              placeholder="Imię i nazwisko"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="pel-date">Data złożenia</Label>
            <Input id="pel-date" type="date" value={date} onChange={e => setDate(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button
            onClick={() =>
              onSave({
                pel_status: status === PEL_NONE ? null : (status as PelStatus),
                pel_person: person,
                pel_date: date || null,
              })
            }
          >
            Zapisz
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
