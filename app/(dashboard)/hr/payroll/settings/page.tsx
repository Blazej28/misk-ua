'use client'

import { useApp } from '@/lib/context'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { toast } from 'sonner'
import { useState } from 'react'
import { PAYROLL_DEFAULTS_2026 } from '@/lib/payroll-calculator'

export default function PayrollSettingsPage() {
  const { activeCompany } = useApp()
  const [year, setYear] = useState(new Date().getFullYear())
  const defaults = (() => {
    const { year: _y, ...rest } = PAYROLL_DEFAULTS_2026
    return rest
  })()
  const [settings, setSettings] = useState(defaults)

  const handleSave = () => {
    toast.info('Kalkulator wynagrodzeń liczy według stawek ustawowych na 2026 r. Własne stawki nie są jeszcze zapisywane.')
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Ustawienia wynagrodzeń</h1>
        <p className="text-gray-600 mt-2">Skonfiguruj stawki ZUS, PIT i progi dla roku {year}</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Rok podatkowy</CardTitle>
        </CardHeader>
        <CardContent>
          <Label>Rok</Label>
          <Input
            type="number"
            value={year}
            onChange={(e) => setYear(parseInt(e.target.value))}
            className="mt-1 max-w-xs"
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Stawki ZUS 2026</CardTitle>
          <CardDescription>Percentowe stawki składek ubezpieczenia społecznego</CardDescription>
        </CardHeader>
        <CardContent className="grid md:grid-cols-2 gap-6">
          <div className="space-y-4">
            <div>
              <Label>Emerytura pracownik (%)</Label>
              <Input
                type="number"
                step="0.01"
                value={settings.zus_pension_employee}
                onChange={(e) => setSettings({ ...settings, zus_pension_employee: parseFloat(e.target.value) })}
                className="mt-1"
              />
            </div>
            <div>
              <Label>Emerytura pracodawca (%)</Label>
              <Input
                type="number"
                step="0.01"
                value={settings.zus_pension_employer}
                onChange={(e) => setSettings({ ...settings, zus_pension_employer: parseFloat(e.target.value) })}
                className="mt-1"
              />
            </div>
            <div>
              <Label>Rentowa pracownik (%)</Label>
              <Input
                type="number"
                step="0.01"
                value={settings.zus_disability_employee}
                onChange={(e) => setSettings({ ...settings, zus_disability_employee: parseFloat(e.target.value) })}
                className="mt-1"
              />
            </div>
          </div>

          <div className="space-y-4">
            <div>
              <Label>Rentowa pracodawca (%)</Label>
              <Input
                type="number"
                step="0.01"
                value={settings.zus_disability_employer}
                onChange={(e) => setSettings({ ...settings, zus_disability_employer: parseFloat(e.target.value) })}
                className="mt-1"
              />
            </div>
            <div>
              <Label>Chorobowa pracownik (%)</Label>
              <Input
                type="number"
                step="0.01"
                value={settings.zus_sickness_employee}
                onChange={(e) => setSettings({ ...settings, zus_sickness_employee: parseFloat(e.target.value) })}
                className="mt-1"
              />
            </div>
            <div>
              <Label>Fundusz Pracy pracownik (%)</Label>
              <Input
                type="number"
                step="0.01"
                value={settings.zus_unemployment_employee}
                onChange={(e) => setSettings({ ...settings, zus_unemployment_employee: parseFloat(e.target.value) })}
                className="mt-1"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Progi PIT 2026</CardTitle>
        </CardHeader>
        <CardContent className="grid md:grid-cols-2 gap-4">
          <div>
            <Label>Próg przejścia (PLN)</Label>
            <Input
              type="number"
              value={settings.pit_annual_threshold}
              onChange={(e) => setSettings({ ...settings, pit_annual_threshold: parseFloat(e.target.value) })}
              className="mt-1"
            />
          </div>
          <div>
            <Label>Stawka podstawowa (%)</Label>
            <Input
              type="number"
              step="0.01"
              value={settings.pit_basic_rate}
              onChange={(e) => setSettings({ ...settings, pit_basic_rate: parseFloat(e.target.value) })}
              className="mt-1"
            />
          </div>
        </CardContent>
      </Card>

      <div className="flex gap-2">
        <Button onClick={handleSave}>Zapisz ustawienia</Button>
        <Button variant="outline" onClick={() => setSettings(defaults)}>Resetuj do domyślnych</Button>
      </div>
    </div>
  )
}
