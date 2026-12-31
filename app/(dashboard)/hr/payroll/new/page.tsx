'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useApp } from '@/lib/context'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { toast } from 'sonner'

export default function NewPayrollPage() {
  const router = useRouter()
  const { activeCompany } = useApp()
  const [loading, setLoading] = useState(false)
  const [formData, setFormData] = useState({
    name: '',
    pay_period_start: '',
    pay_period_end: '',
    payment_date: '',
  })

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)

    try {
      const res = await fetch('/api/hr/payroll', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_id: activeCompany?.id,
          ...formData,
        }),
      })

      if (res.ok) {
        const data = await res.json()
        toast.success('Lista wynagrodzeń została utworzona')
        router.push(`/hr/payroll/${data.id}`)
      } else {
        toast.error('Błąd podczas tworzenia listy')
      }
    } catch (error) {
      console.error('Error:', error)
      toast.error('Błąd podczas tworzenia listy')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="max-w-2xl">
      <div className="mb-6">
        <h1 className="text-3xl font-bold tracking-tight">Nowa lista wynagrodzeń</h1>
        <p className="text-gray-600 mt-2">Utwórz nową listę wynagrodzeń dla pracowników</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Dane listy wynagrodzeń</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <Label>Miesiąc</Label>
              <Input
                aria-label="Miesiąc"
                type="month"
                onChange={e => {
                  const m = e.target.value
                  if (!/^\d{4}-\d{2}$/.test(m)) return
                  const [y, mm] = m.split('-').map(Number)
                  const last = new Date(Date.UTC(y, mm, 0)).getUTCDate()
                  const months = [
                    'styczeń',
                    'luty',
                    'marzec',
                    'kwiecień',
                    'maj',
                    'czerwiec',
                    'lipiec',
                    'sierpień',
                    'wrzesień',
                    'październik',
                    'listopad',
                    'grudzień',
                  ]
                  setFormData({
                    name: `Lista płac – ${months[mm - 1]} ${y}`,
                    pay_period_start: `${m}-01`,
                    pay_period_end: `${m}-${String(last).padStart(2, '0')}`,
                    payment_date: `${m}-${String(last).padStart(2, '0')}`,
                  })
                }}
                className="mt-1"
              />
              <p className="mt-1 text-xs text-muted-foreground">
                Wypełnia nazwę, okres i datę wypłaty (ostatni dzień miesiąca) – można je zmienić niżej.
              </p>
            </div>

            <div>
              <Label>Nazwa listy</Label>
              <Input
                aria-label="Nazwa listy"
                value={formData.name}
                onChange={e => setFormData({ ...formData, name: e.target.value })}
                placeholder="np. Styczeń 2026"
                className="mt-1"
                required
              />
            </div>

            <div>
              <Label>Początek okresu płacowego</Label>
              <Input
                aria-label="Początek okresu płacowego"
                type="date"
                value={formData.pay_period_start}
                onChange={e => setFormData({ ...formData, pay_period_start: e.target.value })}
                className="mt-1"
                required
              />
            </div>

            <div>
              <Label>Koniec okresu płacowego</Label>
              <Input
                aria-label="Koniec okresu płacowego"
                type="date"
                value={formData.pay_period_end}
                onChange={e => setFormData({ ...formData, pay_period_end: e.target.value })}
                className="mt-1"
                required
              />
            </div>

            <div>
              <Label>Data wypłaty</Label>
              <Input
                aria-label="Data wypłaty"
                type="date"
                value={formData.payment_date}
                onChange={e => setFormData({ ...formData, payment_date: e.target.value })}
                className="mt-1"
                required
              />
            </div>

            <div className="flex gap-2 pt-4">
              <Button type="submit" disabled={loading}>
                {loading ? 'Tworzenie...' : 'Utwórz listę'}
              </Button>
              <Button type="button" variant="outline" onClick={() => router.back()}>
                Anuluj
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
