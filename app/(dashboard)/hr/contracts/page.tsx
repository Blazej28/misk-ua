'use client'

import { useEffect, useState } from 'react'
import { useApp } from '@/lib/context'
import { EmploymentContract, Employee } from '@/lib/types'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Plus, FileText, AlertCircle } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import Link from 'next/link'

export default function ContractsPage() {
  const { activeCompany } = useApp()
  const [contracts, setContracts] = useState<(EmploymentContract & { employee?: Employee })[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!activeCompany) return

    const fetchContracts = async () => {
      try {
        const res = await fetch(`/api/hr/contracts?companyId=${activeCompany.id}`)
        if (res.ok) setContracts(await res.json())
      } catch (error) {
        console.error('[v0] Error fetching contracts:', error)
      } finally {
        setLoading(false)
      }
    }

    fetchContracts()
  }, [activeCompany])

  const expiringContracts = contracts.filter(c => {
    if (!c.end_date) return false
    const daysUntilExpiry = (new Date(c.end_date).getTime() - new Date().getTime()) / (1000 * 60 * 60 * 24)
    return daysUntilExpiry <= 90 && daysUntilExpiry > 0
  })

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold">Umowy zatrudnienia</h1>
          <p className="text-muted-foreground">Zarządzaj umowami pracowników</p>
        </div>
        <Link href="/hr/contracts/new">
          <Button>
            <Plus className="mr-2 h-4 w-4" />
            Nowa umowa
          </Button>
        </Link>
      </div>

      {/* Warnings */}
      {expiringContracts.length > 0 && (
        <Card className="border-yellow-200 bg-yellow-50">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-yellow-900">
              <AlertCircle className="h-5 w-5" />
              {expiringContracts.length} umów wygasa w ciągu 90 dni
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {expiringContracts.map(contract => (
                <div key={contract.id} className="p-3 bg-white rounded-lg flex items-center justify-between">
                  <div>
                    <p className="font-medium">{contract.employee?.first_name} {contract.employee?.last_name}</p>
                    <p className="text-sm text-muted-foreground">Wygasa: {new Date(contract.end_date!).toLocaleDateString('pl-PL')}</p>
                  </div>
                  <Link href={`/hr/contracts/${contract.id}`}>
                    <Button variant="outline" size="sm">Edytuj</Button>
                  </Link>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Contracts Grid */}
      <div className="grid gap-4">
        {loading ? (
          <div>Ładowanie...</div>
        ) : contracts.length === 0 ? (
          <Card>
            <CardContent className="pt-6 text-center">
              <p className="text-muted-foreground">Brak umów</p>
            </CardContent>
          </Card>
        ) : (
          contracts.map(contract => (
            <Card key={contract.id} className="hover:shadow-lg transition-shadow">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <FileText className="h-5 w-5 text-blue-600" />
                    <div>
                      <CardTitle className="text-lg">
                        {contract.employee?.first_name} {contract.employee?.last_name}
                      </CardTitle>
                      <p className="text-sm text-muted-foreground">
                        {contract.contract_type === 'employment_contract' && 'Umowa o pracę'}
                        {contract.contract_type === 'civil_law' && 'Umowa cywilnoprawna'}
                      </p>
                    </div>
                  </div>
                  <Badge variant={contract.is_active ? 'default' : 'outline'}>
                    {contract.is_active ? 'Aktywna' : 'Nieaktywna'}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <div>
                    <p className="text-xs text-muted-foreground">Data początkowa</p>
                    <p className="font-medium">{new Date(contract.start_date).toLocaleDateString('pl-PL')}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Data końcowa</p>
                    <p className="font-medium">{contract.is_permanent ? 'Brak (stała)' : new Date(contract.end_date!).toLocaleDateString('pl-PL')}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Wynagrodzenie</p>
                    <p className="font-medium">{contract.salary_gross.toLocaleString('pl-PL')} PLN</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Godziny/tydzień</p>
                    <p className="font-medium">{contract.hours_per_week}h</p>
                  </div>
                </div>
                <div className="flex gap-2 pt-2">
                  <Link href={`/hr/contracts/${contract.id}`}>
                    <Button variant="outline" size="sm">Edytuj</Button>
                  </Link>
                </div>
              </CardContent>
            </Card>
          ))
        )}
      </div>
    </div>
  )
}
