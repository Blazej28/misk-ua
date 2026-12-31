'use client'

import { APP_LOCALE } from '@/lib/country'
import { useEffect, useState } from 'react'
import { useApp } from '@/lib/context'
import { SalaryCalculationRequest, SalaryCalculationResult } from '@/lib/types'
import { calculateSalary } from '@/lib/payroll-calculator'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { toast } from 'sonner'
import { Checkbox } from '@/components/ui/checkbox'

export default function SalaryCalculatorPage() {
  const { activeCompany } = useApp()

  const [grossSalary, setGrossSalary] = useState('5000')
  const [contractType, setContractType] = useState('employment_contract')
  const [civilLawType, setCivilLawType] = useState('full_zus')
  const [bonuses, setBonuses] = useState('0')
  const [ppk, setPpk] = useState(true)
  const [elevatedCosts, setElevatedCosts] = useState(false)
  const [pit2, setPit2] = useState(true)
  const [sickness, setSickness] = useState(true)
  const [youthRelief, setYouthRelief] = useState(false)
  const [settings, setSettings] = useState<Parameters<typeof calculateSalary>[1]>({})

  // stawki z Ustawień wynagrodzeń (ustawowe albo zmienione przez administratora)
  useEffect(() => {
    fetch(`/api/hr/payroll/params?year=${new Date().getFullYear()}`)
      .then(r => (r.ok ? r.json() : null))
      .then((d: { fields?: { path: string; value: number }[] } | null) => {
        if (!d?.fields) return
        const v = Object.fromEntries(d.fields.map(f => [f.path, f.value]))
        setSettings({
          zus_pension_employee: v['rates.pension'],
          zus_pension_employer: v['rates.pension'],
          zus_disability_employee: v['rates.disabilityEmployee'],
          zus_disability_employer: v['rates.disabilityEmployer'],
          zus_sickness_employee: v['rates.sickness'],
          zus_unemployment_employer: v['rates.fp'],
          zus_accident_employer: v['rates.accidentDefault'],
          ppk_employee_rate: v['rates.ppkEmployee'],
          ppk_employer_rate: v['rates.ppkEmployer'],
          pit_annual_threshold: v.taxThreshold,
          pit_basic_rate: v['rates.taxLow'],
          pit_high_rate: v['rates.taxHigh'],
        })
      })
      .catch(() => {})
  }, [])
  const [result, setResult] = useState<SalaryCalculationResult | null>(null)

  const handleCalculate = async () => {
    try {
      const request: Parameters<typeof calculateSalary>[0] = {
        gross_salary: parseFloat(grossSalary) || 0,
        contract_type: contractType as any,
        civil_law_type: (contractType === 'civil_law' ? civilLawType : undefined) as any,
        pay_month: new Date().getMonth() + 1,
        pay_year: new Date().getFullYear(),
        bonuses: parseFloat(bonuses) || 0,
        ppk,
        elevated_costs: elevatedCosts,
        pit2,
        sickness,
        youth_relief: contractType === 'employment_contract' && youthRelief,
      }

      const calculation = calculateSalary(request, settings)
      setResult(calculation)
    } catch (error) {
      console.error('Error calculating salary:', error)
      toast.error('Błąd podczas obliczania wynagrodzenia')
    }
  }

  useEffect(() => {
    handleCalculate()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ppk, elevatedCosts, pit2, sickness, youthRelief, contractType, civilLawType, settings])

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Kalkulator wynagrodzeń</h1>
        <p className="text-gray-600 mt-2">Oblicz wynagrodzenie netto i składki ZUS dla różnych rodzajów umów</p>
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        {/* Input Card */}
        <Card>
          <CardHeader>
            <CardTitle>Dane do obliczenia</CardTitle>
            <CardDescription>Uzupełnij parametry wynagrodzenia</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <Label>Rodzaj umowy</Label>
              <Select value={contractType} onValueChange={setContractType}>
                <SelectTrigger aria-label="Rodzaj umowy" className="mt-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="employment_contract">Umowa o pracę</SelectItem>
                  <SelectItem value="civil_law">Umowa zlecenie</SelectItem>
                  <SelectItem value="task_order">Umowa o dzieło</SelectItem>
                  <SelectItem value="b2b">B2B</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {contractType === 'civil_law' && (
              <div>
                <Label>Typ umowy zlecenia</Label>
                <Select value={civilLawType} onValueChange={setCivilLawType}>
                  <SelectTrigger aria-label="Typ umowy zlecenia" className="mt-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="full_zus">Pełne składki ZUS</SelectItem>
                    <SelectItem value="healthcare_only">Tylko ubezpieczenie zdrowotne</SelectItem>
                    <SelectItem value="student">Student - brak składek</SelectItem>
                    <SelectItem value="pensioner">Emeryt - tylko zdrowotne</SelectItem>
                    <SelectItem value="no_contributions">Brak składek</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}

            <div>
              <Label>Stawka brutto (PLN)</Label>
              <Input
                aria-label="Stawka brutto (PLN)"
                type="number"
                value={grossSalary}
                onChange={e => setGrossSalary(e.target.value)}
                onBlur={handleCalculate}
                className="mt-1"
              />
            </div>

            <div>
              <Label>Dodatki/Premie (PLN)</Label>
              <Input
                aria-label="Dodatki/Premie (PLN)"
                type="number"
                value={bonuses}
                onChange={e => setBonuses(e.target.value)}
                onBlur={handleCalculate}
                className="mt-1"
              />
            </div>

            {contractType === 'employment_contract' && (
              <div className="space-y-2">
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox checked={ppk} onCheckedChange={v => setPpk(v === true)} />
                  PPK (pracownik 2%, pracodawca 1,5%)
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox checked={elevatedCosts} onCheckedChange={v => setElevatedCosts(v === true)} />
                  Podwyższone koszty 300 грн (dojazd z innej miejscowości)
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox checked={youthRelief} onCheckedChange={v => setYouthRelief(v === true)} />
                  Ulga dla młodych do 26 lat (bez PIT)
                </label>
              </div>
            )}
            {contractType === 'civil_law' && civilLawType === 'full_zus' && (
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={sickness} onCheckedChange={v => setSickness(v === true)} />
                Dobrowolne chorobowe (2,45%)
              </label>
            )}
            {contractType !== 'b2b' && (
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={pit2} onCheckedChange={v => setPit2(v === true)} />
                PIT-2 złożony (kwota zmniejszająca 300 грн)
              </label>
            )}

            <Button onClick={handleCalculate} className="w-full">
              Oblicz
            </Button>
          </CardContent>
        </Card>

        {/* Results Card */}
        {result && (
          <Card>
            <CardHeader>
              <CardTitle>Wynik obliczenia</CardTitle>
              <CardDescription>Szczegółowy rozkład wynagodzenia</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-3">
                <div className="flex justify-between pb-2 border-b">
                  <span>Wynagrodzenie brutto:</span>
                  <span className="font-semibold">
                    {result.gross_salary.toLocaleString(APP_LOCALE, {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}{' '}
                    PLN
                  </span>
                </div>

                {result.zus_employee > 0 && (
                  <div className="flex justify-between text-red-600">
                    <span>ZUS pracownik:</span>
                    <span>
                      -
                      {result.zus_employee.toLocaleString(APP_LOCALE, {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}{' '}
                      PLN
                    </span>
                  </div>
                )}

                {result.health_insurance > 0 && (
                  <div className="flex justify-between text-red-600">
                    <span>Ubezpieczenie zdrowotne:</span>
                    <span>
                      -
                      {result.health_insurance.toLocaleString(APP_LOCALE, {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}{' '}
                      PLN
                    </span>
                  </div>
                )}

                {result.pit_tax > 0 && (
                  <div className="flex justify-between text-red-600">
                    <span>PIT:</span>
                    <span>
                      -
                      {result.pit_tax.toLocaleString(APP_LOCALE, {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}{' '}
                      PLN
                    </span>
                  </div>
                )}

                {result.zus_ppk > 0 && (
                  <div className="flex justify-between text-red-600">
                    <span>PPK:</span>
                    <span>
                      -
                      {result.zus_ppk.toLocaleString(APP_LOCALE, {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}{' '}
                      PLN
                    </span>
                  </div>
                )}

                {result.zus_employer > 0 && (
                  <div className="flex justify-between text-orange-700 dark:text-orange-400 bg-orange-50 p-2 rounded">
                    <span>ZUS pracodawca (koszty):</span>
                    <span>
                      {result.zus_employer.toLocaleString(APP_LOCALE, {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}{' '}
                      PLN
                    </span>
                  </div>
                )}

                <div className="flex justify-between text-lg font-bold pb-2 border-t pt-2 text-green-700 dark:text-green-400">
                  <span>Wynagrodzenie netto:</span>
                  <span>
                    {result.net_salary.toLocaleString(APP_LOCALE, {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}{' '}
                    PLN
                  </span>
                </div>
              </div>

              {result.breakdown.length > 0 && (
                <details className="pt-4 border-t">
                  <summary className="cursor-pointer font-semibold">Szczegółowy rozkład</summary>
                  <div className="mt-3 space-y-2 text-sm">
                    {result.breakdown.map((item, idx) => (
                      <div key={idx} className="flex justify-between">
                        <span>{item.description}</span>
                        <span className={item.amount < 0 ? 'text-red-600' : ''}>
                          {item.amount.toLocaleString(APP_LOCALE, {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}{' '}
                          PLN
                        </span>
                      </div>
                    ))}
                  </div>
                </details>
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  )
}
