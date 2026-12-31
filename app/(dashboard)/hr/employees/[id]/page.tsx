'use client'

import { useEffect, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { recordCompany, useFollowCompany } from '@/lib/use-follow-company'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { EmployeeForm, employeeToForm, type EmployeeFormValues } from '@/components/hr/employee-form'
import type { Employee } from '@/lib/types'
import { InsuranceHistory } from '@/components/hr/insurance-history'
import { EmploymentContracts } from '@/components/hr/employment-contracts'
import { WorkerOverlapNote } from '@/components/hr/person-overlaps'

export default function EditEmployeePage() {
  const router = useRouter()
  const { id } = useParams<{ id: string }>()
  const [employee, setEmployee] = useState<Employee | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  // Zmiana firmy w nagłówku zamyka kartę poprzedniej firmy
  const { mismatch } = useFollowCompany(recordCompany(employee), '/hr/employees')

  useEffect(() => {
    if (!id) return
    fetch(`/api/hr/employees/${id}`)
      .then(async res => {
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(data?.error || 'Nie udało się wczytać pracownika')
        setEmployee(data)
      })
      .catch(e => setLoadError(e instanceof Error ? e.message : 'Nie udało się wczytać pracownika'))
  }, [id])

  const handleSubmit = async (values: EmployeeFormValues) => {
    setSaving(true)
    try {
      const res = await fetch(`/api/hr/employees/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error || 'Nie udało się zapisać zmian')
      toast.success('Zapisano zmiany')
      router.push('/hr/employees')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Nie udało się zapisać zmian')
    } finally {
      setSaving(false)
    }
  }

  if (mismatch) return <p className="p-6 text-sm text-muted-foreground">Przełączam firmę…</p>
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex items-center gap-3">
        <Link href="/hr/employees">
          <Button variant="ghost" size="icon" aria-label="Wróć">
            <ArrowLeft className="h-4 w-4" />
          </Button>
        </Link>
        <div>
          <h1 className="text-3xl font-bold">
            {employee ? `${employee.first_name} ${employee.last_name}` : 'Pracownik'}
          </h1>
          <p className="text-muted-foreground">Edycja danych pracownika</p>
        </div>
        {employee && (
          <Button variant="outline" size="sm" className="ml-auto" asChild>
            <Link href={`/hr/zaswiadczenia?pracownik=${employee.id}`}>Zaświadczenie o zatrudnieniu</Link>
          </Button>
        )}
      </div>
      {employee && <WorkerOverlapNote companyId={employee.company_id} kind="employee" id={employee.id} />}
      {loadError ? (
        <p className="text-destructive">{loadError}</p>
      ) : !employee ? (
        <p className="text-muted-foreground">Ładowanie...</p>
      ) : (
        <EmployeeForm
          initial={employeeToForm(employee)}
          submitLabel="Zapisz zmiany"
          saving={saving}
          showStatus
          onSubmit={handleSubmit}
          onCancel={() => router.push('/hr/employees')}
        />
      )}
      {employee && <EmploymentContracts companyId={employee.company_id} employeeId={employee.id} />}
      {employee && <InsuranceHistory companyId={employee.company_id} employeeId={employee.id} />}
    </div>
  )
}
