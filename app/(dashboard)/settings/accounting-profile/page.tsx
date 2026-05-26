'use client'

import { ArrowLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import Link from 'next/link'
import { useApp } from '@/lib/context'
import { AccountingProfileEditor } from '@/components/jdg/accounting-profile-editor'

export default function AccountingProfilePage() {
  const { activeCompany } = useApp()
  
  if (!activeCompany) {
    return (
      <div className="flex items-center justify-center h-[50vh]">
        <p className="text-muted-foreground">Wybierz firmę, aby zobaczyć profil księgowy</p>
      </div>
    )
  }
  
  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center gap-4">
        <Button variant="ghost" className="-ml-2" asChild>
          <Link href="/settings">
            <ArrowLeft className="h-4 w-4 mr-2" />
            Wróć do ustawień
          </Link>
        </Button>
      </div>
      
      {/* Accounting Profile Editor */}
      <AccountingProfileEditor
        companyId={activeCompany.id}
        companyName={activeCompany.name}
      />
    </div>
  )
}
