'use client'

import { useEffect, useState } from 'react'
import { useApp } from '@/lib/context'
import { Employee } from '@/lib/types'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Badge } from '@/components/ui/badge'
import { Plus, Search, Mail, Phone } from 'lucide-react'
import Link from 'next/link'
import type { Worker } from '@/lib/hr/attendance/types'

const statusBadgeColor: Record<string, string> = {
  active: 'bg-green-100 text-green-800',
  on_leave: 'bg-blue-100 text-blue-800',
  terminated: 'bg-red-100 text-red-800',
  suspended: 'bg-yellow-100 text-yellow-800',
}

export default function EmployeesPage() {
  const { activeCompany } = useApp()
  const [employees, setEmployees] = useState<Employee[]>([])
  const [search, setSearch] = useState('')
  const [contractors, setContractors] = useState<Worker[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!activeCompany) return

    const fetchEmployees = async () => {
      try {
        const query = new URLSearchParams({
          companyId: activeCompany.id,
          search: search,
        })
        const [res, workRes] = await Promise.all([
          fetch(`/api/hr/employees?${query}`),
          fetch(`/api/hr/attendance/workers?companyId=${encodeURIComponent(activeCompany.id)}`),
        ])
        if (res.ok) {
          setEmployees(await res.json())
        }
        if (workRes.ok) setContractors((await workRes.json()).workers ?? [])
      } catch (error) {
        console.error('[v0] Error fetching employees:', error)
      } finally {
        setLoading(false)
      }
    }

    const timer = setTimeout(fetchEmployees, 300)
    return () => clearTimeout(timer)
  }, [activeCompany, search])

  const q = search.trim().toLowerCase()
  const shownContractors = contractors.filter(c => !q || `${c.first_name} ${c.last_name}`.toLowerCase().includes(q))
  const total = employees.length + shownContractors.length

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold">Pracownicy</h1>
          <p className="text-muted-foreground">Zarządzaj bazą pracowników firmy</p>
        </div>
        <Link href="/hr/attendance?tab=workers&add=1">
          <Button>
            <Plus className="mr-2 h-4 w-4" />
            Nowy pracownik
          </Button>
        </Link>
      </div>

      {/* Search */}
      <Card>
        <CardHeader>
          <CardTitle>Wyszukaj pracownika</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Szukaj po imieniu, nazwisku lub e-mailu..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-10"
            />
          </div>
        </CardContent>
      </Card>

      {/* Employees Table */}
      <Card>
        <CardHeader>
          <CardTitle>Lista pracowników ({total})</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Imię i nazwisko</TableHead>
                  <TableHead>Stanowisko</TableHead>
                  <TableHead>Dział</TableHead>
                  <TableHead>Umowa do</TableHead>
                  <TableHead>E-mail</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Akcje</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow>
                    <TableCell colSpan={7} className="text-center py-4">
                      Ładowanie...
                    </TableCell>
                  </TableRow>
                ) : total === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="text-center py-4">
                      Brak pracowników
                    </TableCell>
                  </TableRow>
                ) : (
                  employees.map(employee => (
                    <TableRow key={employee.id}>
                      <TableCell className="font-medium">
                        {employee.first_name} {employee.last_name}
                      </TableCell>
                      <TableCell>{employee.position || '-'}</TableCell>
                      <TableCell>{employee.department || '-'}</TableCell>
                      <TableCell>-</TableCell>
                      <TableCell>
                        <a href={`mailto:${employee.email}`} className="text-blue-600 hover:underline">
                          {employee.email}
                        </a>
                      </TableCell>
                      <TableCell>
                        <Badge className={statusBadgeColor[employee.status]}>
                          {employee.status === 'active' && 'Aktywny'}
                          {employee.status === 'on_leave' && 'Na urlopie'}
                          {employee.status === 'terminated' && 'Rozwiązany'}
                          {employee.status === 'suspended' && 'Zawieszony'}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <Link href={`/hr/employees/${employee.id}`}>
                          <Button variant="ghost" size="sm">Edytuj</Button>
                        </Link>
                      </TableCell>
                    </TableRow>
                  ))
                )}
                {!loading &&
                  shownContractors.map(c => (
                    <TableRow key={c.id}>
                      <TableCell className="font-medium">
                        {c.first_name} {c.last_name}
                      </TableCell>
                      <TableCell>{c.position || '-'}</TableCell>
                      <TableCell>Umowa zlecenie{c.contract_number ? ` ${c.contract_number}` : ''}</TableCell>
                      <TableCell>
                        <ContractEnd end={c.contract_end} />
                      </TableCell>
                      <TableCell>-</TableCell>
                      <TableCell>
                        <Badge className={statusBadgeColor[c.active ? 'active' : 'terminated']}>{c.active ? 'Aktywny' : 'Nieaktywny'}</Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <Link href={`/hr/attendance?tab=workers&edit=${c.id}`}>
                          <Button variant="ghost" size="sm">Edytuj</Button>
                        </Link>
                      </TableCell>
                    </TableRow>
                  ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

/** Data końca umowy: czerwona, gdy wygasła albo zostało ≤ 7 dni, pomarańczowa przy ≤ 30 dniach. */
function ContractEnd({ end }: { end: string | null }) {
  if (!end) return <span className="text-muted-foreground">bezterminowo</span>
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw' }).format(new Date())
  const days = Math.round((Date.parse(end + 'T12:00:00Z') - Date.parse(today + 'T12:00:00Z')) / 86_400_000)
  const cls =
    days < 0 || days <= 7
      ? 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200'
      : days <= 30
        ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200'
        : ''
  const label = end.split('-').reverse().join('.')
  if (!cls) return <span>{label}</span>
  return (
    <span className={`whitespace-nowrap rounded px-1.5 py-0.5 text-sm ${cls}`}>
      {label} · {days < 0 ? 'wygasła' : days === 0 ? 'dziś' : `${days} dni`}
    </span>
  )
}
