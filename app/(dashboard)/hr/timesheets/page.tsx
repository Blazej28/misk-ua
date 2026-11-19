'use client'

import { useEffect, useState } from 'react'
import { useApp } from '@/lib/context'
import { Timesheet } from '@/lib/types'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Plus, Clock } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import Link from 'next/link'

export default function TimesheetsPage() {
  const { activeCompany } = useApp()
  const [timesheets, setTimesheets] = useState<Timesheet[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!activeCompany) return

    const fetchTimesheets = async () => {
      try {
        const res = await fetch(`/api/hr/timesheets?companyId=${activeCompany.id}`)
        if (res.ok) setTimesheets(await res.json())
      } catch (error) {
        console.error('[v0] Error:', error)
      } finally {
        setLoading(false)
      }
    }

    fetchTimesheets()
  }, [activeCompany])

  const statusBadgeColor: Record<string, string> = {
    draft: 'bg-gray-100 text-gray-800',
    submitted: 'bg-blue-100 text-blue-800',
    approved: 'bg-green-100 text-green-800',
    rejected: 'bg-red-100 text-red-800',
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold">Czas pracy</h1>
          <p className="text-muted-foreground">Ewidencja czasu pracy i nadgodzin</p>
        </div>
        <Link href="/hr/timesheets/new">
          <Button>
            <Plus className="mr-2 h-4 w-4" />
            Nowy wpis
          </Button>
        </Link>
      </div>

      <Card>
        <CardContent className="pt-6">
          {loading ? (
            <div>Ładowanie...</div>
          ) : timesheets.length === 0 ? (
            <div className="text-center text-muted-foreground">Brak wpisów czasu pracy</div>
          ) : (
            <div className="space-y-3">
              {timesheets.map(ts => (
                <div key={ts.id} className="p-4 border rounded-lg flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <Clock className="h-5 w-5 text-purple-600" />
                    <div>
                      <p className="font-medium">{new Date(ts.work_date).toLocaleDateString('pl-PL')}</p>
                      <p className="text-sm text-muted-foreground">{ts.hours_worked}h pracy</p>
                    </div>
                  </div>
                  <Badge className={statusBadgeColor[ts.status]}>
                    {ts.status === 'draft' && 'Wersja robocza'}
                    {ts.status === 'submitted' && 'Wysłana'}
                    {ts.status === 'approved' && 'Zatwierdzona'}
                    {ts.status === 'rejected' && 'Odrzucona'}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
