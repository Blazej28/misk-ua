'use client'

import { useEffect, useState } from 'react'
import { Users2 } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { withCompany } from '@/lib/company-link'
import { HR_SPLIT_TEXTS as T } from '@/lib/hr-split-texts'

interface HrClient {
  id: string
  name: string
  nip: string | null
}

/**
 * Panel księgowej: firmy, w których konto ma tylko rolę „Kadry” (np. biuro kadrowe, gdy księgowość prowadzi
 * inne biuro). „Otwórz kadry” przełącza do firmy (Tryb użytkownika) na Kadry i płace. Bez takich firm – nic.
 */
export function HrClientsCard() {
  const [list, setList] = useState<HrClient[]>([])
  useEffect(() => {
    fetch('/api/office/hr-clients', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : { companies: [] }))
      .then(j => setList(j.companies ?? []))
      .catch(() => setList([]))
  }, [])
  if (!list.length) return null
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <Users2 className="h-5 w-5" /> {T.officeTitle} ({list.length})
        </CardTitle>
        <CardDescription>{T.officeDesc}</CardDescription>
      </CardHeader>
      <CardContent className="divide-y">
        {list.map(c => (
          <div key={c.id} className="flex items-center justify-between gap-3 py-2">
            <div>
              <div className="font-medium">{c.name}</div>
              {c.nip && <div className="text-xs text-muted-foreground">NIP {c.nip}</div>}
            </div>
            <Button size="sm" variant="outline" asChild>
              {/* pełne przejście: lib/context.tsx przełącza na firmę z ?firma= (Tryb użytkownika) */}
              <a href={withCompany('/hr', c.id)}>{T.officeOpen}</a>
            </Button>
          </div>
        ))}
      </CardContent>
    </Card>
  )
}
