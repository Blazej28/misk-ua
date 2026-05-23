'use client'

import { useApp } from '@/lib/context'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { 
  Building2,
  Calendar,
  FileText,
  CheckCircle,
  Clock,
  AlertTriangle,
  Download
} from 'lucide-react'

export default function ClientSettlementsPage() {
  const { activeCompany } = useApp()

  if (!activeCompany) {
    return (
      <div className="flex items-center justify-center h-[60vh]">
        <div className="text-center">
          <Building2 className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
          <h2 className="text-xl font-semibold mb-2">Brak aktywnej firmy</h2>
          <p className="text-muted-foreground">Wybierz firmę z górnego paska</p>
        </div>
      </div>
    )
  }

  // Mock settlements data
  const settlements = [
    {
      id: '1',
      month: 'Maj 2026',
      status: 'in_progress',
      documentsCount: 8,
      missingCount: 2,
      vatDue: 1250.00,
      pitDue: 890.00,
      zusDue: 1650.43,
    },
    {
      id: '2',
      month: 'Kwiecień 2026',
      status: 'completed',
      documentsCount: 12,
      missingCount: 0,
      vatDue: 980.00,
      pitDue: 750.00,
      zusDue: 1650.43,
    },
    {
      id: '3',
      month: 'Marzec 2026',
      status: 'completed',
      documentsCount: 10,
      missingCount: 0,
      vatDue: 1100.00,
      pitDue: 820.00,
      zusDue: 1650.43,
    },
  ]

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'completed':
        return <Badge className="bg-green-100 text-green-700">Zakończone</Badge>
      case 'in_progress':
        return <Badge className="bg-yellow-100 text-yellow-700">W trakcie</Badge>
      case 'pending':
        return <Badge className="bg-blue-100 text-blue-700">Oczekuje</Badge>
      default:
        return <Badge variant="outline">{status}</Badge>
    }
  }

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('pl-PL', {
      style: 'currency',
      currency: 'PLN',
    }).format(amount)
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            Rozliczenia
          </h1>
          <p className="text-muted-foreground">
            Historia rozliczeń firmy {activeCompany.name}
          </p>
        </div>
      </div>

      {/* Current Month Card */}
      <Card className="border-primary/20 bg-primary/5">
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle className="flex items-center gap-2">
              <Calendar className="h-5 w-5" />
              Bieżący miesiąc: Maj 2026
            </CardTitle>
            {getStatusBadge('in_progress')}
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 md:grid-cols-4">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-green-100">
                <FileText className="h-5 w-5 text-green-600" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Dokumenty</p>
                <p className="text-xl font-semibold">8</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-orange-100">
                <AlertTriangle className="h-5 w-5 text-orange-600" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Brakujące</p>
                <p className="text-xl font-semibold">2</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-blue-100">
                <Clock className="h-5 w-5 text-blue-600" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Do zapłaty VAT</p>
                <p className="text-xl font-semibold">{formatCurrency(1250)}</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-purple-100">
                <CheckCircle className="h-5 w-5 text-purple-600" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">ZUS</p>
                <p className="text-xl font-semibold">{formatCurrency(1650.43)}</p>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Past Settlements */}
      <div className="space-y-4">
        <h2 className="text-lg font-semibold">Historia rozliczeń</h2>
        
        {settlements.map((settlement) => (
          <Card key={settlement.id}>
            <CardContent className="pt-6">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                  <div className="p-3 rounded-lg bg-muted">
                    <Calendar className="h-6 w-6 text-muted-foreground" />
                  </div>
                  <div>
                    <h3 className="font-semibold">{settlement.month}</h3>
                    <p className="text-sm text-muted-foreground">
                      {settlement.documentsCount} dokumentów
                    </p>
                  </div>
                </div>
                
                <div className="flex items-center gap-6">
                  <div className="text-right">
                    <p className="text-sm text-muted-foreground">VAT</p>
                    <p className="font-medium">{formatCurrency(settlement.vatDue)}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm text-muted-foreground">PIT</p>
                    <p className="font-medium">{formatCurrency(settlement.pitDue)}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm text-muted-foreground">ZUS</p>
                    <p className="font-medium">{formatCurrency(settlement.zusDue)}</p>
                  </div>
                  {getStatusBadge(settlement.status)}
                  <Button variant="outline" size="sm">
                    <Download className="h-4 w-4 mr-2" />
                    Raport
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  )
}
