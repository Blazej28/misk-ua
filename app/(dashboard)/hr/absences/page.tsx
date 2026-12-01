'use client'

import { useEffect, useState } from 'react'
import { useApp } from '@/lib/context'
import { Absence } from '@/lib/types'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Plus, Calendar } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import Link from 'next/link'
import { InfoTip } from '@/components/personal/info-tip'

export default function AbsencesPage() {
  const { activeCompany } = useApp()
  const [absences, setAbsences] = useState<Absence[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!activeCompany) return

    const fetchAbsences = async () => {
      try {
        const res = await fetch(`/api/hr/absences?companyId=${activeCompany.id}`)
        if (res.ok) setAbsences(await res.json())
      } catch (error) {
        console.error('[v0] Error:', error)
      } finally {
        setLoading(false)
      }
    }

    fetchAbsences()
  }, [activeCompany])

  const absenceTypeLabels: Record<string, string> = {
    vacation: 'Urlop',
    sick_leave: 'Urlop chorobowy',
    unpaid: 'Urlop bezpłatny',
    parental: 'Urlop rodzicielski',
    sabbatical: 'Sabatyka',
    other: 'Inne',
  }

  const statusBadgeColor: Record<string, string> = {
    pending: 'bg-yellow-100 text-yellow-800',
    approved: 'bg-green-100 text-green-800',
    rejected: 'bg-red-100 text-red-800',
    cancelled: 'bg-gray-100 text-gray-800',
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold">Nieobecności <InfoTip icon="help" label="Co tu widać?">Urlopy, choroby, urlopy macierzyńskie</InfoTip></h1>
        </div>
        <Link href="/hr/absences/new">
          <Button>
            <Plus className="mr-2 h-4 w-4" />
            Nowa nieobecność
          </Button>
        </Link>
      </div>

      <Card>
        <CardContent className="pt-6">
          {loading ? (
            <div>Ładowanie...</div>
          ) : absences.length === 0 ? (
            <div className="text-center text-muted-foreground">Brak nieobecności</div>
          ) : (
            <div className="space-y-3">
              {absences.map(absence => (
                <div key={absence.id} className="p-4 border rounded-lg flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <Calendar className="h-5 w-5 text-blue-600" />
                    <div>
                      <p className="font-medium">{absenceTypeLabels[absence.absence_type]}</p>
                      <p className="text-sm text-muted-foreground">
                        {new Date(absence.start_date).toLocaleDateString('pl-PL')} - {new Date(absence.end_date).toLocaleDateString('pl-PL')} ({absence.days_count} dni)
                      </p>
                    </div>
                  </div>
                  <Badge className={statusBadgeColor[absence.status]}>
                    {absence.status === 'pending' && 'Oczekuje'}
                    {absence.status === 'approved' && 'Zatwierdzona'}
                    {absence.status === 'rejected' && 'Odrzucona'}
                    {absence.status === 'cancelled' && 'Anulowana'}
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
