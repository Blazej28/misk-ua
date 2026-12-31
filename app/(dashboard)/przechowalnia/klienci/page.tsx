'use client'

import { Suspense, useMemo, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Loader2, Search, UserPlus } from 'lucide-react'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { T } from '@/lib/przechowalnia/texts'
import { money } from '@/lib/przechowalnia/country'
import { matchesQuery } from '@/lib/przechowalnia/core'
import { MigrationNotice, Page, TiresHeader } from '@/components/przechowalnia/ui'
import { useOverview } from '@/components/przechowalnia/use-overview'
import { CustomerForm } from '@/components/przechowalnia/customer-form'

function Customers() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const router = useRouter()
  const sp = useSearchParams()
  const { data, needsMigration } = useOverview(companyId)
  const [adding, setAdding] = useState(sp.get('nowy') === '1')
  const [q, setQ] = useState('')

  const rows = useMemo(() => {
    if (!data) return []
    return data.customers
      .filter(c => !c.archived)
      .map(c => {
        const plates = data.vehicles.filter(v => v.customer_id === c.id).map(v => v.plate)
        const stored = data.sets.filter(s => s.customer_id === c.id && s.status === 'stored').length
        const due = data.charges
          .filter(x => x.customer_id === c.id && x.status === 'unpaid')
          .reduce((a, x) => a + Number(x.amount), 0)
        return { ...c, plates, stored, due }
      })
      .filter(c => matchesQuery([c.name, c.phone, c.email, ...c.plates], q))
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [data, q])

  if (!companyId) return <p className="p-6 text-muted-foreground">{T.selectCompany}</p>
  return (
    <Page>
      <TiresHeader
        title={T.customers.title}
        actions={
          <Button onClick={() => setAdding(true)}>
            <UserPlus className="mr-1.5 h-4 w-4" /> {T.panel.newCustomer}
          </Button>
        }
      />
      <MigrationNotice show={needsMigration} />
      {adding && (
        <Card className="border-primary">
          <CardHeader>
            <CardTitle className="text-base">{T.panel.newCustomer}</CardTitle>
          </CardHeader>
          <CardContent>
            <CustomerForm
              companyId={companyId}
              withVehicle
              onCancel={() => setAdding(false)}
              onSaved={id => router.push(`/przechowalnia/klienci/${id}`)}
            />
          </CardContent>
        </Card>
      )}
      <div className="relative w-full sm:w-96">
        <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
        <Input className="pl-8" placeholder={T.searchPlaceholder} value={q} onChange={e => setQ(e.target.value)} />
      </div>
      {!data ? (
        !needsMigration && <Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" />
      ) : (
        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{T.customers.name}</TableHead>
                  <TableHead>{T.customers.phone}</TableHead>
                  <TableHead>{T.customers.vehicles}</TableHead>
                  <TableHead>{T.panel.stored}</TableHead>
                  <TableHead className="text-right">{T.customers.balance}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map(c => (
                  <TableRow
                    key={c.id}
                    className="cursor-pointer"
                    onClick={() => router.push(`/przechowalnia/klienci/${c.id}`)}
                  >
                    <TableCell className="font-medium">
                      {c.name}
                      <span className="block text-xs text-muted-foreground">{c.email}</span>
                    </TableCell>
                    <TableCell>{c.phone}</TableCell>
                    <TableCell className="font-mono text-xs">{c.plates.join(', ')}</TableCell>
                    <TableCell>{c.stored || ''}</TableCell>
                    <TableCell className={`text-right ${c.due > 0 ? 'font-medium text-red-600' : ''}`}>
                      {c.due > 0 ? money(c.due) : ''}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {rows.length === 0 && (
              <p className="py-6 text-center text-sm text-muted-foreground">
                {data.customers.length ? T.nothingFound : T.customers.empty}
              </p>
            )}
          </CardContent>
        </Card>
      )}
    </Page>
  )
}

export default function CustomersPage() {
  return (
    <Suspense fallback={null}>
      <Customers />
    </Suspense>
  )
}
