'use client'

import { Suspense } from 'react'
import { AmlPage } from '@/components/office/aml/aml-page'

/** Panel biura → „AML – przeciwdziałanie praniu pieniędzy” (/biuro/aml). */
export default function OfficeAmlPage() {
  return (
    <Suspense fallback={null}>
      <AmlPage />
    </Suspense>
  )
}
