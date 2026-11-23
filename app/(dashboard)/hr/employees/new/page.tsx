'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { EmployeeForm, emptyEmployeeForm, type EmployeeFormValues } from '@/components/hr/employee-form'

export default function NewEmployeePage() {
  const router = useRouter()
  const { activeCompany } = useApp()
  const [saving, setSaving] = useState(false)

  const handleSubmit = async (values: EmployeeFormValues) => {
    if (!activeCompany) {
      toast.error('Najpierw wybierz firmę')
      return
    }
    setSaving(true)
    try {
      const res = await fetch('/api/hr/employees', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...values, company_id: activeCompany.id }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error || 'Nie udało się dodać pracownika')
      toast.success('Pracownik dodany')
      router.push('/hr/employees')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Nie udało się dodać pracownika')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex items-center gap-3">
        <Link href="/hr/employees">
          <Button variant="ghost" size="icon" aria-label="Wróć">
            <ArrowLeft className="h-4 w-4" />
          </Button>
        </Link>
        <div>
          <h1 className="text-3xl font-bold">Nowy pracownik</h1>
          <p className="text-muted-foreground">Dodaj osobę do bazy pracowników firmy</p>
        </div>
      </div>
      <EmployeeForm
        initial={emptyEmployeeForm()}
        submitLabel="Dodaj pracownika"
        saving={saving}
        onSubmit={handleSubmit}
        onCancel={() => router.push('/hr/employees')}
      />
    </div>
  )
}
