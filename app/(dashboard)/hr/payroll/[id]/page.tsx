'use client'

import Link from 'next/link'

import { useState, useEffect } from 'react'
import { useParams } from 'next/navigation'
import { useApp } from '@/lib/context'
import { PayrollList, PayrollEntry } from '@/lib/types'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'
import { Plus, Download, Send, CheckCircle } from 'lucide-react'

export default function PayrollDetailPage() {
  const params = useParams()
  const { activeCompany } = useApp()
  const payrollId = params.id as string

  const [payroll, setPayroll] = useState<PayrollList | null>(null)
  const [entries, setEntries] = useState<PayrollEntry[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!payrollId) return

    const fetchPayroll = async () => {
      try {
        const res = await fetch(`/api/hr/payroll/${payrollId}`)
        if (res.ok) {
          setPayroll(await res.json())
        }

        const entriesRes = await fetch(`/api/hr/payroll/entries?payrollListId=${payrollId}`)
        if (entriesRes.ok) {
          setEntries(await entriesRes.json())
        }
      } catch (error) {
        console.error('[v0] Error:', error)
        toast.error('Błąd podczas ładowania danych')
      } finally {
        setLoading(false)
      }
    }

    fetchPayroll()
  }, [payrollId])

  if (loading) return <div>Ładowanie...</div>
  if (!payroll) return <div>Nie znaleziono listy wynagrodzeń</div>

  const getStatusColor = (status: string) => {
    const colors: Record<string, string> = {
      draft: 'bg-gray-100 text-gray-800',
      calculated: 'bg-blue-100 text-blue-800',
      ai_reviewed: 'bg-purple-100 text-purple-800',
      sent_to_client: 'bg-orange-100 text-orange-800',
      approved_by_accountant: 'bg-green-100 text-green-800',
      paid: 'bg-emerald-100 text-emerald-800',
    }
    return colors[status] || 'bg-gray-100'
  }

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-start">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">{payroll.name}</h1>
          <p className="text-gray-600 mt-1">
            {new Date(payroll.pay_period_start).toLocaleDateString('pl-PL')} - {new Date(payroll.pay_period_end).toLocaleDateString('pl-PL')}
          </p>
        </div>
        <Badge className={getStatusColor(payroll.status)}>
          {payroll.status === 'draft' && 'Projekt'}
          {payroll.status === 'calculated' && 'Obliczona'}
          {payroll.status === 'ai_reviewed' && 'Zweryfikowana'}
          {payroll.status === 'sent_to_client' && 'Wysłana'}
          {payroll.status === 'approved_by_accountant' && 'Zatwierdzona'}
          {payroll.status === 'paid' && 'Wypłacona'}
        </Badge>
      </div>

      <div className="grid grid-cols-3 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-gray-600">Wynagrodzenie brutto</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">{payroll.total_gross.toLocaleString('pl-PL', { minimumFractionDigits: 2 })} PLN</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-gray-600">Wynagrodzenie netto</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold text-green-600">{payroll.total_net.toLocaleString('pl-PL', { minimumFractionDigits: 2 })} PLN</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-gray-600">Składki pracodawcy</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold text-orange-600">{payroll.total_company_contributions.toLocaleString('pl-PL', { minimumFractionDigits: 2 })} PLN</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <div className="flex justify-between items-center">
            <div>
              <CardTitle>Wpisy wynagrodzeń</CardTitle>
              <CardDescription>{entries.length} pracowników</CardDescription>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" asChild>
                <Link href="/hr/employees/new">
                  <Plus className="w-4 h-4 mr-2" />
                  Dodaj pracownika
                </Link>
              </Button>
              <Button variant="outline" size="sm">
                <Download className="w-4 h-4 mr-2" />
                Eksportuj
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Pracownik</TableHead>
                  <TableHead>Typ umowy</TableHead>
                  <TableHead className="text-right">Brutto</TableHead>
                  <TableHead className="text-right">ZUS pracownik</TableHead>
                  <TableHead className="text-right">PIT</TableHead>
                  <TableHead className="text-right">Netto</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {entries.map((entry) => (
                  <TableRow key={entry.id}>
                    <TableCell className="font-medium">{entry.employee_id}</TableCell>
                    <TableCell>
                      {entry.contract_type === 'employment_contract' && 'Umowa o pracę'}
                      {entry.contract_type === 'civil_law' && 'Umowa zlecenie'}
                      {entry.contract_type === 'task_order' && 'Umowa o dzieło'}
                      {entry.contract_type === 'b2b' && 'B2B'}
                    </TableCell>
                    <TableCell className="text-right">{entry.gross_salary.toLocaleString('pl-PL', { minimumFractionDigits: 2 })}</TableCell>
                    <TableCell className="text-right">{entry.zus_employee.toLocaleString('pl-PL', { minimumFractionDigits: 2 })}</TableCell>
                    <TableCell className="text-right">{entry.pit_tax.toLocaleString('pl-PL', { minimumFractionDigits: 2 })}</TableCell>
                    <TableCell className="text-right font-semibold text-green-600">{entry.net_salary.toLocaleString('pl-PL', { minimumFractionDigits: 2 })}</TableCell>
                    <TableCell>
                      <Badge variant="outline">{entry.status}</Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <div className="flex gap-2 justify-end">
        {payroll.status === 'draft' && (
          <>
            <Button variant="outline">Edytuj</Button>
            <Button>Oblicz</Button>
          </>
        )}
        {payroll.status === 'calculated' && (
          <>
            <Button variant="outline">Wróć do edycji</Button>
            <Button>Wyślij do weryfikacji</Button>
          </>
        )}
        {['ai_reviewed', 'sent_to_client'].includes(payroll.status) && (
          <Button>Zatwierdź</Button>
        )}
      </div>
    </div>
  )
}
