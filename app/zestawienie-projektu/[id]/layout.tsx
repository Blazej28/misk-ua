'use client'

import { useEffect } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { useAuth } from '@/lib/auth'

/** Zestawienie projektu: osobna strona do druku (bez menu), także dla udziałowców z Panelem inwestora. */
export default function ReportLayout({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth()
  const router = useRouter()
  const pathname = usePathname() ?? '/'
  useEffect(() => {
    if (!isLoading && !isAuthenticated) router.replace(`/login?next=${encodeURIComponent(pathname)}`)
  }, [isAuthenticated, isLoading, pathname, router])
  return (
    <div className="min-h-screen bg-white text-neutral-900 [color-scheme:light]">
      {isLoading || !isAuthenticated ? <div className="h-screen" /> : children}
    </div>
  )
}
