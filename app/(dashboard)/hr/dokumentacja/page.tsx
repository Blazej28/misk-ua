'use client'

import { Suspense } from 'react'
import { EmployeeDocumentation } from '@/components/hr/employee-documentation'

export default function EmployeeDocumentationPage() {
  return (
    <Suspense fallback={null}>
      <EmployeeDocumentation />
    </Suspense>
  )
}
