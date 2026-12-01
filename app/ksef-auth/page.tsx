'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2 } from 'lucide-react'

/** Stary adres logowania do KSeF – teraz okno „Połącz z KSeF” w kreatorze KSeF */
export default function KsefAuthRedirectPage() {
  const router = useRouter()
  useEffect(() => {
    router.replace('/integrations/ksef/wizard?polacz=1')
  }, [router])
  return (
    <div className="min-h-screen flex items-center justify-center">
      <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
    </div>
  )
}
