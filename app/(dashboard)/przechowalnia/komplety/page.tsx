'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Loader2, PackagePlus, Search } from 'lucide-react'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { T } from '@/lib/przechowalnia/texts'
import { fmtDate } from '@/lib/przechowalnia/country'
import { matchesQuery } from '@/lib/przechowalnia/core'
import {
  MigrationNotice,
  Page,
  SeasonBadge,
  StatusBadge,
  TiresHeader,
  placeLabel,
  tiresText,
} from '@/components/przechowalnia/ui'
import { useOverview } from '@/components/przechowalnia/use-overview'

const FILTERS = [
  { key: 'stored', label: T.sets.filterStored },
  { key: 'released', label: T.sets.filterReleased },
  { key: 'replace', label: T.sets.filterReplace },
  { key: 'all', label: T.sets.filterAll },
] as const

/** Lista kompletów opon z filtrami i wyszukiwaniem. */
export default function SetsPage() {
  const { activeCompany } = useApp()
  const router = useRouter()
  const { data, needsMigration } = useOverview(activeCompany?.id)
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['key']>('stored')
  const [q, setQ] = useState('')

  const rows = useMemo(() => {
    if (!data) return []
    const cust = new Map(data.customers.map(c => [c.id, c]))
    const plate = new Map(data.vehicles.map(v => [v.id, v.plate]))
    return data.sets
      .filter(s =>
        filter === 'all'
          ? true
          : filter === 'replace'
            ? s.needs_replacement && s.status === 'stored'
            : s.status === filter,
      )
      .map(s => ({
        ...s,
        customer: cust.get(s.customer_id),
        plate: s.vehicle_id ? (plate.get(s.vehicle_id) ?? '') : '',
        place: placeLabel(data.locations, s.location_id),
      }))
      .filter(s => matchesQuery([s.number, s.customer?.name, s.customer?.phone, s.plate, s.size, s.brand, s.place], q))
  }, [data, filter, q])

  if (!activeCompany) return <p className="p-6 text-muted-foreground">{T.selectCompany}</p>
  return (
    <Page>
      <TiresHeader
        title={T.sets.title}
        actions={
          <Button asChild>
            <Link href="/przechowalnia/komplety/nowy">
              <PackagePlus className="mr-1.5 h-4 w-4" /> {T.panel.newSet}
            </Link>
          </Button>
        }
      />
      <MigrationNotice show={needsMigration} />
      <div className="flex flex-wrap items-center gap-2">
        {FILTERS.map(f => (
          <Button
            key={f.key}
            size="sm"
            variant={filter === f.key ? 'default' : 'outline'}
            onClick={() => setFilter(f.key)}
          >
            {f.label}
          </Button>
        ))}
        <div className="relative ml-auto w-full sm:w-80">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input className="pl-8" placeholder={T.searchPlaceholder} value={q} onChange={e => setQ(e.target.value)} />
        </div>
      </div>
      {!data ? (
        !needsMigration && <Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" />
      ) : data.sets.length === 0 ? (
        <Card>
          <CardContent className="p-8 text-center text-sm text-muted-foreground">{T.sets.empty}</CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{T.sets.number}</TableHead>
                  <TableHead>{T.sets.customer}</TableHead>
                  <TableHead>{T.sets.vehicle}</TableHead>
                  <TableHead>{T.sets.season}</TableHead>
                  <TableHead>{T.sets.tires}</TableHead>
                  <TableHead>{T.sets.place}</TableHead>
                  <TableHead>{T.sets.until}</TableHead>
                  <TableHead>{T.sets.status}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map(s => (
                  <TableRow
                    key={s.id}
                    className="cursor-pointer"
                    onClick={() => router.push(`/przechowalnia/komplety/${s.id}`)}
                  >
                    <TableCell className="font-mono font-medium">{s.number}</TableCell>
                    <TableCell>
                      {s.customer?.name}
                      <span className="block text-xs text-muted-foreground">{s.customer?.phone}</span>
                    </TableCell>
                    <TableCell className="font-mono text-xs">{s.plate}</TableCell>
                    <TableCell>
                      <SeasonBadge season={s.season} />
                    </TableCell>
                    <TableCell className="text-sm">
                      {tiresText(s)}
                      {s.needs_replacement && <span className="block text-xs text-red-600">{T.sets.replace}</span>}
                    </TableCell>
                    <TableCell className="font-mono">
                      {s.status === 'stored'
                        ? s.place || <span className="text-amber-700 dark:text-amber-400">{T.sets.noPlace}</span>
                        : ''}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm">
                      {s.status === 'stored' ? fmtDate(s.storage_until) : ''}
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={s.status} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {rows.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">{T.nothingFound}</p>}
          </CardContent>
        </Card>
      )}
    </Page>
  )
}
