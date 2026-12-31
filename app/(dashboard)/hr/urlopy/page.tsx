'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { useApp } from '@/lib/context'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { CalendarPlus } from 'lucide-react'

type Row = {
  employee_id: string
  name: string
  seniorityYears: number
  base: number
  entitlement: number
  carryOver: number
  used: number
  planned: number
  remaining: number
  notes: string[]
}

export default function VacationsPage() {
  const { activeCompany } = useApp()
  const [year, setYear] = useState(new Date().getFullYear())
  const [rows, setRows] = useState<Row[] | null>(null)

  useEffect(() => {
    if (!activeCompany?.id || year < 2000) return
    setRows(null)
    fetch(`/api/hr/vacations?companyId=${activeCompany.id}&year=${year}`)
      .then(r => (r.ok ? r.json() : { rows: [] }))
      .then(d => setRows(d.rows ?? []))
      .catch(() => setRows([]))
  }, [activeCompany?.id, year])

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Urlopy</h1>
          <p className="mt-1 text-muted-foreground">
            Wymiar urlopu wypoczynkowego pracowników na etacie: 20 albo 26 dni wg stażu (szkoła + poprzednia praca z
            historii ubezpieczeń), proporcjonalnie do etatu i miesięcy zatrudnienia w roku.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Input
            aria-label="Rok"
            type="number"
            value={year}
            onChange={e => setYear(parseInt(e.target.value) || year)}
            className="w-24"
          />
          <Button asChild size="sm">
            <Link href="/hr/absences">
              <CalendarPlus className="mr-2 h-4 w-4" />
              Zaplanuj urlop
            </Link>
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Karta urlopowa {year}</CardTitle>
          <CardDescription>
            Wykorzystany = urlopy do dziś, zaplanowany = urlopy wpisane w Nieobecnościach na kolejne dni. Wykształcenie
            uzupełnisz w kartotece pracownika.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {rows === null ? (
            <p className="text-sm text-muted-foreground">Ładowanie…</p>
          ) : rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">Brak pracowników z umową o pracę w tej firmie.</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Pracownik</TableHead>
                    <TableHead className="text-right">Staż</TableHead>
                    <TableHead className="text-right">Wymiar</TableHead>
                    <TableHead className="text-right">Zaległy</TableHead>
                    <TableHead className="text-right">Wykorzystany</TableHead>
                    <TableHead className="text-right">Zaplanowany</TableHead>
                    <TableHead className="text-right">Pozostało</TableHead>
                    <TableHead>Uwagi</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map(r => (
                    <TableRow key={r.employee_id}>
                      <TableCell className="font-medium">
                        <Link href={`/hr/employees/${r.employee_id}`} className="hover:underline">
                          {r.name}
                        </Link>
                      </TableCell>
                      <TableCell className="text-right">{r.seniorityYears} lat</TableCell>
                      <TableCell className="text-right">
                        {r.entitlement} z {r.base}
                      </TableCell>
                      <TableCell className="text-right">{r.carryOver}</TableCell>
                      <TableCell className="text-right">{r.used}</TableCell>
                      <TableCell className="text-right">{r.planned}</TableCell>
                      <TableCell className={`text-right font-semibold ${r.remaining < 0 ? 'text-red-600' : ''}`}>
                        {r.remaining}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">{r.notes.join(' · ')}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
