'use client'

import { APP_LOCALE } from '@/lib/country'
import { useEffect, useState } from 'react'
import { useApp } from '@/lib/context'
import { PayrollList } from '@/lib/types'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Plus, Eye, Trash2, FileSpreadsheet } from 'lucide-react'
import Link from 'next/link'
import { toast } from 'sonner'

export default function PayrollListsPage() {
  const { activeCompany } = useApp()
  const [payrolls, setPayrolls] = useState<PayrollList[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!activeCompany) return

    const fetchPayrolls = async () => {
      try {
        const res = await fetch(`/api/hr/payroll?companyId=${activeCompany.id}`)
        if (res.ok) {
          setPayrolls(await res.json())
        }
      } catch (error) {
        console.error('Error fetching payrolls:', error)
        toast.error('Błąd podczas ładowania list wynagrodzeń')
      } finally {
        setLoading(false)
      }
    }

    fetchPayrolls()
  }, [activeCompany])

  const getStatusColor = (status: string) => {
    const colors: Record<string, string> = {
      draft: 'bg-gray-100 text-gray-800',
      calculated: 'bg-blue-100 text-blue-800',
      ai_reviewed: 'bg-purple-100 text-purple-800',
      sent_to_client: 'bg-orange-100 text-orange-800',
      client_approved: 'bg-teal-100 text-teal-800',
      approved_by_accountant: 'bg-green-100 text-green-800',
      paid: 'bg-emerald-100 text-emerald-800',
      booked: 'bg-slate-100 text-slate-800',
      archived: 'bg-gray-200 text-gray-700',
    }
    return colors[status] || 'bg-gray-100 text-gray-800'
  }

  const getStatusLabel = (status: string) => {
    const labels: Record<string, string> = {
      draft: 'Projekt',
      calculated: 'Obliczone',
      ai_reviewed: 'Zweryfikowane',
      sent_to_client: 'Wysłane',
      client_approved: 'Zatwierdzone',
      approved_by_accountant: 'Zatwierdzone',
      paid: 'Wypłacone',
      booked: 'Zaakseptowane',
      archived: 'Archiwum',
    }
    return labels[status] || status
  }

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Listy wynagrodzeń</h1>
          <p className="text-gray-600 mt-2">Zarządzaj listami wynagrodzeń i procesami płacowymi</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/hr/payroll/zbiorcza">
            <Button variant="outline">
              <FileSpreadsheet className="w-4 h-4 mr-2" />
              Lista płac zbiorcza
            </Button>
          </Link>
          <Link href="/hr/payroll/new">
            <Button>
              <Plus className="w-4 h-4 mr-2" />
              Nowa lista
            </Button>
          </Link>
        </div>
      </div>

      {payrolls.length === 0 ? (
        <Card>
          <CardContent className="pt-6 text-center py-12">
            <p className="text-gray-500 mb-4">Brak list wynagrodzeń</p>
            <Link href="/hr/payroll/new">
              <Button variant="outline">Utwórz pierwszą listę</Button>
            </Link>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4">
          {payrolls.map(payroll => (
            <Card key={payroll.id} className="hover:shadow-md transition-shadow">
              <CardContent className="pt-6">
                <div className="flex justify-between items-start mb-4">
                  <div>
                    <h3 className="font-semibold text-lg">{payroll.name}</h3>
                    <p className="text-sm text-gray-600">
                      {new Date(payroll.pay_period_start).toLocaleDateString(APP_LOCALE)} -{' '}
                      {new Date(payroll.pay_period_end).toLocaleDateString(APP_LOCALE)}
                    </p>
                  </div>
                  <Badge className={getStatusColor(payroll.status)}>{getStatusLabel(payroll.status)}</Badge>
                </div>

                <div className="grid grid-cols-3 gap-4 mb-4 pb-4 border-b">
                  <div>
                    <p className="text-sm text-gray-600">Brutto</p>
                    <p className="font-semibold">
                      {payroll.total_gross.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2 })} PLN
                    </p>
                  </div>
                  <div>
                    <p className="text-sm text-gray-600">Netto</p>
                    <p className="font-semibold">
                      {payroll.total_net.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2 })} PLN
                    </p>
                  </div>
                  <div>
                    <p className="text-sm text-gray-600">Składki pracodawcy</p>
                    <p className="font-semibold">
                      {payroll.total_company_contributions.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2 })} PLN
                    </p>
                  </div>
                </div>

                <div className="flex gap-2">
                  <Link href={`/hr/payroll/${payroll.id}`}>
                    <Button variant="outline" size="sm">
                      <Eye className="w-4 h-4 mr-2" />
                      Szczegóły
                    </Button>
                  </Link>
                  <Link href={`/hr/payroll/zbiorcza?month=${String(payroll.pay_period_start).slice(0, 7)}`}>
                    <Button variant="ghost" size="sm">
                      <FileSpreadsheet className="w-4 h-4 mr-2" />
                      Zbiorcza za miesiąc
                    </Button>
                  </Link>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
