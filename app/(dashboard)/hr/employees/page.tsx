'use client'

import { PersonOverlapAlert } from '@/components/hr/person-overlaps'
import { useEffect, useState } from 'react'
import { useApp } from '@/lib/context'
import { Employee } from '@/lib/types'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Badge } from '@/components/ui/badge'
import { Plus, Search, Mail, Phone } from 'lucide-react'
import Link from 'next/link'
import type { Worker } from '@/lib/hr/attendance/types'
import { contractLabel } from '@/lib/hr/contract-types'
import { medicalStatus, medicalText, todayPl } from '@/lib/hr/attendance/medical'
import { legalStatus, legalText } from '@/lib/hr/legalization/assess'
import { useModuleEnabled } from '@/lib/use-company-access'
import { ContractEnd } from '@/components/hr/contract-end'

const statusBadgeColor: Record<string, string> = {
  active: 'bg-green-100 text-green-800',
  on_leave: 'bg-blue-100 text-blue-800',
  terminated: 'bg-red-100 text-red-800',
  suspended: 'bg-yellow-100 text-yellow-800',
}

export default function EmployeesPage() {
  const { activeCompany } = useApp()
  const legalOn = useModuleEnabled(activeCompany?.id, 'legalization')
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
        console.error('Error fetching employees:', error)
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
        </div>
        <Link href="/hr/attendance?tab=workers&add=1">
          <Button>
            <Plus className="mr-2 h-4 w-4" />
            Nowy pracownik
          </Button>
        </Link>
      </div>

      <PersonOverlapAlert companyId={activeCompany?.id} />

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
              onChange={e => setSearch(e.target.value)}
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
                    <TableCell colSpan={7}>
                      <EmptyState
                        title="Brak pracowników"
                        hint="Dodaj pierwszą osobę: imię, nazwisko i rodzaj umowy wystarczą, resztę uzupełnisz później."
                        actions={[{ label: 'Nowy pracownik', href: '/hr/attendance?tab=workers&add=1' }]}
                      />
                    </TableCell>
                  </TableRow>
                ) : (
                  employees.map(employee => (
                    <TableRow key={employee.id}>
                      <TableCell className="font-medium">
                        {employee.first_name} {employee.last_name}
                      </TableCell>
                      <TableCell>{employee.position || '-'}</TableCell>
                      <TableCell>{employee.department || contractLabel(employee.contract_type)}</TableCell>
                      <TableCell>-</TableCell>
                      <TableCell>
                        {employee.email ? (
                          <a href={`mailto:${employee.email}`} className="text-blue-600 hover:underline">
                            {employee.email}
                          </a>
                        ) : (
                          '-'
                        )}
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
                          <Button variant="ghost" size="sm">
                            Edytuj
                          </Button>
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
                      <TableCell>
                        {contractLabel(c.contract_type)}
                        {c.contract_number ? ` ${c.contract_number}` : ''}
                      </TableCell>
                      <TableCell>
                        <ContractEnd end={c.contract_end} />
                      </TableCell>
                      <TableCell>-</TableCell>
                      <TableCell>
                        <Badge className={statusBadgeColor[c.active ? 'active' : 'terminated']}>
                          {c.active ? 'Aktywny' : 'Nieaktywny'}
                        </Badge>
                        {c.active &&
                          (() => {
                            const ms = medicalStatus(c)
                            if (ms.status !== 'missing' && ms.status !== 'expired' && ms.status !== 'expiring')
                              return null
                            return (
                              <div
                                className={`mt-1 text-xs ${ms.status === 'expiring' ? 'text-amber-700 dark:text-amber-400' : 'text-rose-600'}`}
                              >
                                {medicalText(ms, c.medical_exam_valid_until)}
                              </div>
                            )
                          })()}
                        {c.active &&
                          legalOn &&
                          (() => {
                            const ls = legalStatus(c, todayPl())
                            if (ls.status !== 'missing' && ls.status !== 'expired' && ls.status !== 'expiring')
                              return null
                            return (
                              <div
                                className={`mt-1 text-xs ${ls.status === 'expiring' ? 'text-amber-700 dark:text-amber-400' : 'text-rose-600'}`}
                              >
                                {legalText(ls)}
                              </div>
                            )
                          })()}
                      </TableCell>
                      <TableCell className="text-right">
                        <Link href={`/hr/attendance?tab=workers&edit=${c.id}`}>
                          <Button variant="ghost" size="sm">
                            Edytuj
                          </Button>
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
