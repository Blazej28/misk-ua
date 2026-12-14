'use client'

import { useEffect, useState } from 'react'
import { useApp } from '@/lib/context'
import { Employee, HRAlert } from '@/lib/types'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Plus, AlertTriangle, Users, Briefcase, Clock, ClipboardList, ClipboardCheck, Globe, Scale } from 'lucide-react'
import Link from 'next/link'
import type { Worker } from '@/lib/hr/attendance/types'
import { endingContracts } from '@/lib/hr/attendance/contracts'
import { legalAlerts, legalText } from '@/lib/hr/legalization/assess'
import { todayPl } from '@/lib/hr/attendance/medical'
import { useModuleEnabled } from '@/lib/use-company-access'

export default function HRDashboard() {
  const { activeCompany } = useApp()
  const legalOn = useModuleEnabled(activeCompany?.id, 'legalization')
  const [employees, setEmployees] = useState<Employee[]>([])
  const [alerts, setAlerts] = useState<HRAlert[]>([])
  const [contractors, setContractors] = useState<Worker[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!activeCompany) return

    // Fetch employees and alerts
    const fetchData = async () => {
      try {
        const [empRes, alertRes, workRes] = await Promise.all([
          fetch(`/api/hr/employees?companyId=${activeCompany.id}`),
          fetch(`/api/hr/alerts?companyId=${activeCompany.id}&status=active`),
          fetch(`/api/hr/attendance/workers?companyId=${encodeURIComponent(activeCompany.id)}`),
        ])

        if (empRes.ok) setEmployees(await empRes.json())
        if (workRes.ok) setContractors((await workRes.json()).workers ?? [])
        if (alertRes.ok) setAlerts(await alertRes.json())
      } catch (error) {
        console.error('Error fetching HR data:', error)
      } finally {
        setLoading(false)
      }
    }

    fetchData()
  }, [activeCompany])

  // Zleceniobiorcy z kartoteki list obecności liczą się razem z pracownikami
  const activeEmployees = employees.filter(e => e.status === 'active').length + contractors.filter(c => c.active).length
  const totalEmployees = employees.length + contractors.length
  const ending = endingContracts(contractors)
  const legal = legalOn ? legalAlerts(contractors, todayPl()) : []
  const onLeaveEmployees = employees.filter(e => e.status === 'on_leave').length

  if (loading) {
    return <div className="p-8">Ładowanie...</div>
  }

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-4xl font-bold">HR i Kadry</h1>
        </div>
        <Link href="/hr/attendance?tab=workers&add=1">
          <Button>
            <Plus className="mr-2 h-4 w-4" />
            Dodaj pracownika
          </Button>
        </Link>
      </div>

      {/* Key Metrics */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-medium text-muted-foreground">Pracownicy razem</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{totalEmployees}</div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-medium text-muted-foreground">Aktywni</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-green-600">{activeEmployees}</div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-medium text-muted-foreground">Na urlopie</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-blue-600">{onLeaveEmployees}</div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-medium text-muted-foreground">Alerty</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-orange-600">{alerts.length + ending.length + legal.length}</div>
          </CardContent>
        </Card>
      </div>

      {ending.length > 0 && (
        <Card className="border-amber-300">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-amber-600" />
              Kończące się umowy
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            {ending.map(e => (
              <Link key={e.worker.id} href={`/hr/attendance?tab=workers&edit=${e.worker.id}`} className="block hover:underline">
                {e.worker.last_name} {e.worker.first_name}:{' '}
                {e.days < 0 ? 'umowa wygasła' : e.days === 0 ? 'kończy się dziś' : `kończy się za ${e.days} dni`} (
                {e.worker.contract_end!.split('-').reverse().join('.')})
              </Link>
            ))}
          </CardContent>
        </Card>
      )}

      {legal.length > 0 && (
        <Card className="border-rose-300">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Globe className="h-5 w-5 text-rose-600" />
              Legalizacja cudzoziemców
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            {legal.map(e => (
              <Link key={e.worker.id} href={`/hr/attendance?tab=workers&edit=${e.worker.id}`} className="block hover:underline">
                {e.worker.last_name} {e.worker.first_name}: {legalText(e)}
              </Link>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Alerts Section */}
      {alerts.length > 0 && (
        <Card className="border-orange-200 bg-orange-50">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-orange-600" />
              Ważne alerty
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {alerts.slice(0, 5).map(alert => (
                <div key={alert.id} className="flex items-center justify-between p-3 bg-white rounded-lg">
                  <div>
                    <p className="font-medium">{alert.title}</p>
                    <p className="text-sm text-muted-foreground">{alert.description}</p>
                  </div>
                  <span className="text-xs px-2 py-1 bg-orange-100 text-orange-700 rounded">
                    {alert.priority}
                  </span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Quick Links */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        <Card className="hover:shadow-lg transition-shadow cursor-pointer border-primary/40">
          <Link href="/hr/attendance">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ClipboardList className="h-5 w-5" />
                Listy obecności i rachunki
              </CardTitle>
              <CardDescription>Co miesiąc: godziny zleceniobiorców → listy i rachunki do druku</CardDescription>
            </CardHeader>
          </Link>
        </Card>

        <Card className="hover:shadow-lg transition-shadow cursor-pointer">
          <Link href="/hr/listy-godzin">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ClipboardCheck className="h-5 w-5" />
                Табелі годин від бригадирів
              </CardTitle>
              <CardDescription>Бригадир вносить і затверджує години групи → кадри приймають до Табелів</CardDescription>
            </CardHeader>
          </Link>
        </Card>

        <Card className="hover:shadow-lg transition-shadow cursor-pointer">
          <Link href="/hr/rozliczenie-wyplat">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Scale className="h-5 w-5" />
                Звірка виплат
              </CardTitle>
              <CardDescription>Нараховано за відомостями ↔ перекази і каса: переплати до повернення і недоплати</CardDescription>
            </CardHeader>
          </Link>
        </Card>

        <Card className="hover:shadow-lg transition-shadow cursor-pointer">
          <Link href="/hr/employees">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Users className="h-5 w-5" />
                Pracownicy
              </CardTitle>
              <CardDescription>Zarządzaj bazą pracowników</CardDescription>
            </CardHeader>
          </Link>
        </Card>

        <Card className="hover:shadow-lg transition-shadow cursor-pointer">
          <Link href="/hr/contracts">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Briefcase className="h-5 w-5" />
                Umowy
              </CardTitle>
              <CardDescription>Umowy zatrudnienia i cywilnoprawne</CardDescription>
            </CardHeader>
          </Link>
        </Card>

        <Card className="hover:shadow-lg transition-shadow cursor-pointer">
          <Link href="/hr/timesheets">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Clock className="h-5 w-5" />
                Czas pracy
              </CardTitle>
              <CardDescription>Ewidencja czasu pracy i nadgodzin</CardDescription>
            </CardHeader>
          </Link>
        </Card>

        <Card className="hover:shadow-lg transition-shadow cursor-pointer">
          <Link href="/hr/absences">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <AlertTriangle className="h-5 w-5" />
                Nieobecności
              </CardTitle>
              <CardDescription>Urlopy, choroby, urlopy macierzyńskie</CardDescription>
            </CardHeader>
          </Link>
        </Card>

        <Card className="hover:shadow-lg transition-shadow cursor-pointer">
          <Link href="/hr/payroll">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Briefcase className="h-5 w-5" />
                Wynagrodzenia
              </CardTitle>
              <CardDescription>Obliczenia wynagrodzeń i wypłaty</CardDescription>
            </CardHeader>
          </Link>
        </Card>

{legalOn && (
        <Card className="hover:shadow-lg transition-shadow cursor-pointer">
          <Link href="/hr/legalizacja">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Globe className="h-5 w-5" />
                Legalizacja pobytu
              </CardTitle>
              <CardDescription>Cudzoziemcy: przewodnik po podstawach pracy, kalkulator 90/180, ściąga</CardDescription>
            </CardHeader>
          </Link>
        </Card>
        )}

        <Card className="hover:shadow-lg transition-shadow cursor-pointer">
          <Link href="/hr/documents">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Briefcase className="h-5 w-5" />
                Dokumenty
              </CardTitle>
              <CardDescription>Certyfikaty, egzaminy, szkolenia</CardDescription>
            </CardHeader>
          </Link>
        </Card>
      </div>
    </div>
  )
}
