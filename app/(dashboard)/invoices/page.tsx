'use client'

import { InvoiceListView } from '@/components/ksef/invoice-list-view'

export default function InvoicesPage() {
  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <InvoiceListView />
      </div>
    </div>
  )
}
