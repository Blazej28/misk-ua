'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, FileSignature, Loader2 } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useApp } from '@/lib/context'
import { LeaseList, type LeaseView } from '@/components/leases/lease-list'
import { InfoTip } from '@/components/personal/info-tip'

const money = (n: number) => n.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** Leasingi: wszystkie umowy leasingu firmy — auta, maszyny, drukarki i inny sprzęt. */
export default function LeasesPage() {
  const { activeCompany } = useApp()
  const [leases, setLeases] = useState<LeaseView[] | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [year, setYear] = useState(String(new Date().getFullYear()))

  const load = useCallback(async () => {
    if (!activeCompany) return
    const res = await fetch(`/api/leases?company_id=${activeCompany.id}&year=${year}`, { cache: 'no-store' })
    const d = await res.json().catch(() => ({}))
    if (!res.ok) {
      setMessage(d.error || 'Nie udało się pobrać umów leasingu')
      setLeases([])
      return
    }
    setMessage(d.ready === false ? d.message : null)
    setLeases(d.leases ?? [])
  }, [activeCompany, year])
  useEffect(() => {
    setLeases(null)
    load()
  }, [load])

  if (!activeCompany || leases === null) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    )
  }

  const active = leases.filter(l => l.progress.status !== 'bought_out')
  const monthly = active.reduce((s, l) => s + (Number(l.installment_net) || 0), 0)
  const remaining = active.reduce((s, l) => s + (l.progress.remainingNet ?? 0), 0)
  const years = Array.from({ length: 5 }, (_, i) => String(new Date().getFullYear() - i))

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold">
            <FileSignature className="h-6 w-6" /> Leasingi
            <InfoTip icon="help" label="Co tu widać?">
              Umowy leasingu firmy: auta, maszyny, drukarki i inny sprzęt. Leasing auta widać też w jego karcie w
              „Pojazdy”.
            </InfoTip>
          </h1>
        </div>
        <Select value={year} onValueChange={setYear}>
          <SelectTrigger className="w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {years.map(y => (
              <SelectItem key={y} value={y}>
                Podatki za {y}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {message && (
        <Card className="border-amber-500/40">
          <CardContent className="flex gap-2 p-4 text-sm">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" /> {message}
          </CardContent>
        </Card>
      )}

      {leases.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-3">
          <Card>
            <CardContent className="pt-5">
              <div className="text-xs text-muted-foreground">Aktywne umowy</div>
              <div className="text-2xl font-bold">{active.length}</div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-5">
              <div className="text-xs text-muted-foreground">Raty miesięcznie (netto)</div>
              <div className="text-2xl font-bold">{money(monthly)} грн</div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-5">
              <div className="text-xs text-muted-foreground">Zostało do spłaty z wykupem (netto)</div>
              <div className="text-2xl font-bold">{money(remaining)} грн</div>
            </CardContent>
          </Card>
        </div>
      )}

      <LeaseList companyId={activeCompany.id} leases={leases} year={year} onChanged={load} />
    </div>
  )
}
