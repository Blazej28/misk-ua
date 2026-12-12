'use client'

import { useEffect } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { useAuth } from '@/lib/auth'
import { Cosmos } from '@/components/investor/investor-ui'

/**
 * Panel inwestora: osobny, pełny ekran (bez menu programu), żeby inwestor bez innej roli w firmie
 * widział tylko swój portfel. Właściciel wraca do programu przyciskiem w nagłówku.
 */
export default function InvestorLayout({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth()
  const router = useRouter()
  const pathname = usePathname() ?? '/inwestor'
  useEffect(() => {
    if (!isLoading && !isAuthenticated) router.replace(`/login?next=${encodeURIComponent(pathname)}`)
  }, [isAuthenticated, isLoading, pathname, router])
  return (
    <div className="dark relative min-h-screen bg-[#05050f] text-white [color-scheme:dark]">
      <Cosmos />
      <div className="relative">{isLoading || !isAuthenticated ? <div className="h-screen" /> : children}</div>
    </div>
  )
}
