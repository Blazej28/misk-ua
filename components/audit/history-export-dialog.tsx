'use client'

import { useState } from 'react'
import { History } from 'lucide-react'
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
  DialogTrigger,
} from '@/components/ui/dialog'

/** Przycisk „Historia do kontroli”: CSV z historią faktur (kto i kiedy dodał, sprawdził, zaksięgował, wystawił, zapłacił). */
export function HistoryExportButton({ companyId }: { companyId: string }) {
  const today = new Date().toLocaleDateString('sv-SE')
  const [from, setFrom] = useState(`${today.slice(0, 4)}-01-01`)
  const [to, setTo] = useState(today)
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) && from <= to
  const href = `/api/audit/history?company_id=${encodeURIComponent(companyId)}&from=${from}&to=${to}`
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline">
          <History className="mr-2 h-4 w-4" /> Historia do kontroli
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Historia do kontroli</DialogTitle>
          <DialogDescription>
            Plik CSV (Excel) z historią faktur zakupu i sprzedaży wystawionych w okresie: kto i kiedy dodał, sprawdził,
            zaksięgował, wystawił, wysłał do KSeF i oznaczył jako zapłaconą. Przydaje się przy kontroli z urzędu.
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="hist-from">Od</Label>
            <Input id="hist-from" type="date" value={from} onChange={e => setFrom(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="hist-to">Do</Label>
            <Input id="hist-to" type="date" value={to} onChange={e => setTo(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button asChild disabled={!valid}>
            <a href={valid ? href : undefined} download>
              Pobierz CSV
            </a>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
