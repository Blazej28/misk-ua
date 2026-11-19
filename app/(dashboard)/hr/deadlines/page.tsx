'use client'

import { useEffect, useState } from 'react'
import { useApp } from '@/lib/context'
import { HRAlert } from '@/lib/types'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { AlertCircle, AlertTriangle } from 'lucide-react'

export default function DeadlinesPage() {
  const { activeCompany } = useApp()
  const [alerts, setAlerts] = useState<HRAlert[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!activeCompany) return

    const fetchAlerts = async () => {
      try {
        const res = await fetch(`/api/hr/alerts?companyId=${activeCompany.id}`)
        if (res.ok) setAlerts(await res.json())
      } catch (error) {
        console.error('[v0] Error:', error)
      } finally {
        setLoading(false)
      }
    }

    fetchAlerts()
  }, [activeCompany])

  const priorityBadgeColor: Record<string, string> = {
    low: 'bg-blue-100 text-blue-800',
    normal: 'bg-gray-100 text-gray-800',
    high: 'bg-yellow-100 text-yellow-800',
    critical: 'bg-red-100 text-red-800',
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold">Terminy i alerty</h1>
        <p className="text-muted-foreground">Ważne daty i przypomnienia</p>
      </div>

      <Card>
        <CardContent className="pt-6">
          {loading ? (
            <div>Ładowanie...</div>
          ) : alerts.length === 0 ? (
            <div className="text-center text-muted-foreground py-8">Brak alertów</div>
          ) : (
            <div className="space-y-3">
              {alerts.map(alert => (
                <div key={alert.id} className="p-4 border rounded-lg">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      {alert.priority === 'critical' ? (
                        <AlertTriangle className="h-5 w-5 text-red-600 mt-1" />
                      ) : (
                        <AlertCircle className="h-5 w-5 text-blue-600 mt-1" />
                      )}
                      <div>
                        <p className="font-medium">{alert.title}</p>
                        {alert.description && (
                          <p className="text-sm text-muted-foreground mt-1">{alert.description}</p>
                        )}
                        {alert.due_date && (
                          <p className="text-sm text-muted-foreground mt-1">
                            Termin: {new Date(alert.due_date).toLocaleDateString('pl-PL')}
                          </p>
                        )}
                      </div>
                    </div>
                    <Badge className={priorityBadgeColor[alert.priority]}>
                      {alert.priority === 'low' && 'Niska'}
                      {alert.priority === 'normal' && 'Normalna'}
                      {alert.priority === 'high' && 'Wysoka'}
                      {alert.priority === 'critical' && 'Krytyczna'}
                    </Badge>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
