'use client'

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { api } from '@/lib/http/client'
import { fmtDateTime } from '@/lib/przechowalnia/country'
import { normalizeSearchText } from '@/lib/search-text'
import { T } from '@/lib/bookings/texts'
import { BookingsHeader, MigrationNotice, Page, selectCls, useCatalog, type ApptRow } from '@/components/wizyty/ui'

interface CustomerSum {
  name: string | null
  phone: string | null
  email: string | null
  contractor_key: string | null
  last: string
  next: string | null
  total: number
  cancelled: number
  no_show: number
}

/** Klienci z wizyt i pełna historia wizyt wybranego klienta. */
export default function CustomersPage() {
  return (
    <Suspense>
      <Customers />
    </Suspense>
  )
}

function Customers() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const sp = useSearchParams()
  const { data: catalog, needsMigration } = useCatalog(companyId)
  const [list, setList] = useState<CustomerSum[] | null>(null)
  const [q, setQ] = useState('')
  const [sel, setSel] = useState<{
    phone?: string | null
    name?: string | null
    contractor_key?: string | null
  } | null>(sp?.get('phone') ? { phone: sp.get('phone') } : sp?.get('name') ? { name: sp.get('name') } : null)
  const [history, setHistory] = useState<ApptRow[] | null>(null)

  useEffect(() => {
    if (!companyId) return
    api<{ customers: CustomerSum[] }>(`/api/wizyty/customers?company_id=${companyId}`)
      .then(r => setList(r.customers))
      .catch(e => toast.error((e as Error).message))
  }, [companyId])
  const loadHistory = useCallback(() => {
    if (!companyId || !sel) return
    const qs = new URLSearchParams({ company_id: companyId })
    if (sel.contractor_key) qs.set('contractor_key', sel.contractor_key)
    else if (sel.phone) qs.set('phone', sel.phone)
    else if (sel.name) qs.set('name', sel.name)
    api<{ history: ApptRow[] }>(`/api/wizyty/customers?${qs}`)
      .then(r => setHistory(r.history))
      .catch(e => toast.error((e as Error).message))
  }, [companyId, sel])
  useEffect(loadHistory, [loadHistory])

  const filtered = useMemo(() => {
    const n = normalizeSearchText(q)
    return (list ?? []).filter(c => !n || normalizeSearchText([c.name, c.phone, c.email].join(' ')).includes(n))
  }, [list, q])
  const res = (id: string | null) => catalog?.resources.find(r => r.id === id)?.name

  if (!companyId) return <p className="p-6 text-muted-foreground">{T.selectCompany}</p>
  return (
    <Page>
      <BookingsHeader title={T.customers.title} subtitle={T.customers.subtitle} />
      <MigrationNotice show={needsMigration} />
      <div className="grid gap-4 lg:grid-cols-[1fr_1.3fr]">
        <div className="space-y-2">
          <input
            className={selectCls}
            placeholder={T.customers.search}
            value={q}
            onChange={e => setQ(e.target.value)}
          />
          {list && !filtered.length && <p className="text-sm text-muted-foreground">{T.customers.empty}</p>}
          {filtered.map((c, i) => (
            <button
              key={`${c.phone}-${c.name}-${i}`}
              type="button"
              onClick={() => setSel({ contractor_key: c.contractor_key, phone: c.phone, name: c.name })}
              className="block w-full rounded-md border p-3 text-left text-sm hover:bg-muted"
            >
              <p className="font-semibold">
                {c.name ?? T.none} <span className="font-normal text-muted-foreground">· {c.phone ?? c.email}</span>
              </p>
              <p className="text-xs text-muted-foreground">
                {T.customers.total}: {c.total} · {T.customers.last}: {fmtDateTime(c.last)}
                {c.next && ` · ${T.customers.next}: ${fmtDateTime(c.next)}`}
                {c.cancelled > 0 && ` · ${T.customers.cancelled}: ${c.cancelled}`}
                {c.no_show > 0 && ` · ${T.customers.noShow}: ${c.no_show}`}
              </p>
            </button>
          ))}
        </div>
        {sel && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                {T.calendar.history}: {sel.name ?? sel.phone}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {history && !history.length && <p className="text-sm text-muted-foreground">{T.customers.empty}</p>}
              {history?.map(a => (
                <div
                  key={a.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2 text-sm"
                >
                  <span>
                    {fmtDateTime(a.starts_at)} · {a.service_name ?? T.none}
                    {res(a.resource_id) && <span className="text-muted-foreground"> · {res(a.resource_id)}</span>}
                  </span>
                  <Badge variant={a.status === 'confirmed' ? 'default' : 'secondary'}>{T.status[a.status]}</Badge>
                </div>
              ))}
            </CardContent>
          </Card>
        )}
      </div>
    </Page>
  )
}
