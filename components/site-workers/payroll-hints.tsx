'use client'

import { APP_LOCALE } from '@/lib/country'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { HardHat } from 'lucide-react'
import { api } from '@/lib/http/client'
import { useSiteWorkersVisible } from '@/lib/use-company-access'
import { fmtHours, hintTarget, WORKER_KIND_LABEL, type WorkerKind } from '@/lib/site-workers/core'

interface Hint {
  worker_id: string
  name: string
  kind: WorkerKind
  employee_id: string | null
  hourly_rate: number | null
  hours: number
  estimate: number | null
  projects: { name: string; hours: number }[]
}

const zl = (n: number) => `${n.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} грн`

/**
 * Podpowiedź z dziennika budów: zaakceptowane godziny pracowników w miesiącu (szacunkowo).
 * Pokazywana w Kadrach i w Pracownikach na budowach; oficjalne kwoty ustala Kadry według wcześniejszych ustaleń.
 * `only`: 'employee' – tylko pracownicy (dodatek do wypłaty), 'other' – podwykonawcy i zewnętrzni (do faktury).
 */
export function SiteHoursHints({
  companyId,
  period,
  only,
}: {
  companyId: string | null | undefined
  period: string
  only?: 'employee' | 'other'
}) {
  const visible = useSiteWorkersVisible(companyId)
  const [rows, setRows] = useState<Hint[] | null>(null)
  useEffect(() => {
    if (!visible || !companyId) return
    api<{ workers: Hint[] }>(`/api/site-workers/hints?company_id=${encodeURIComponent(companyId)}&period=${period}`)
      .then(r => setRows(r.workers))
      .catch(() => setRows([]))
  }, [visible, companyId, period])
  const list = (rows ?? []).filter(r => !only || (only === 'employee' ? r.kind === 'employee' : r.kind !== 'employee'))
  if (!visible || !list.length) return null
  return (
    <div className="rounded-lg border border-sky-300 bg-sky-50 p-3 text-sm text-sky-950 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-100">
      <div className="flex items-center gap-2 font-medium">
        <HardHat className="h-4 w-4" /> Podpowiedź z dziennika budów (szacunkowo, nieoficjalnie)
      </div>
      <p className="mt-0.5 text-xs opacity-80">
        Godziny zgłoszone przez pracowników na WhatsAppie, zweryfikowane i zaakceptowane w Dzienniku budowy. To tylko
        podpowiedź do wypłaty albo do faktury podwykonawcy – oficjalne kwoty ustalasz w Kadrach według wcześniejszych
        ustaleń.
      </p>
      <ul className="mt-2 space-y-1">
        {list.map(h => (
          <li key={h.worker_id} className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span>
              <b>{h.name}</b>{' '}
              <span className="text-xs opacity-80">
                ({WORKER_KIND_LABEL[h.kind]} · {hintTarget(h.kind)})
              </span>
              <span className="block text-xs opacity-80">
                {h.projects.map(p => `${p.name} ${fmtHours(p.hours)}`).join(' · ')}
              </span>
            </span>
            <span className="tabular-nums">
              {fmtHours(h.hours)}
              {h.estimate !== null && ` ≈ ${zl(h.estimate)}`}
            </span>
          </li>
        ))}
      </ul>
      <Link href="/invoices/projects/pracownicy" className="mt-2 inline-block text-xs underline">
        Pracownicy na budowach
      </Link>
    </div>
  )
}
