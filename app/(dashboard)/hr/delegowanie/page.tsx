'use client'

import { Suspense } from 'react'
import { Postings } from '@/components/hr/postings'

export default function PostingsPage() {
  return (
    <Suspense fallback={null}>
      <Postings />
    </Suspense>
  )
}
