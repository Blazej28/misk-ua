'use client'

import Link from 'next/link'
import { Settings } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { InvoiceListView } from '@/components/ksef/invoice-list-view'

export default function InvoicesPage() {
  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="mb-4 flex justify-end">
          <Button variant="outline" size="sm" asChild>
            <Link href="/invoices/settings">
              <Settings className="mr-2 h-4 w-4" />
              Ustawienia faktur
            </Link>
          </Button>
        </div>
        <InvoiceListView />
      </div>
    </div>
  )
}
