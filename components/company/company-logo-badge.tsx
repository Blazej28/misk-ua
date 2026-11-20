'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { LOGO_CHANGED_EVENT } from '@/components/invoicing/company-logo-card'

/** Logo aktywnej firmy w menu (z ustawień faktur). Nic nie pokazuje, gdy firma nie ma logo. */
export function CompanyLogoBadge({ companyId, companyName }: { companyId?: string; companyName?: string }) {
  const [logo, setLogo] = useState<string | null>(null)

  useEffect(() => {
    setLogo(null)
    if (!companyId) return
    let off = false
    fetch(`/api/invoicing/settings/logo?company_id=${encodeURIComponent(companyId)}`)
      .then(r => (r.ok ? r.json() : { logo: null }))
      .then(d => !off && setLogo(d.logo ?? null))
      .catch(() => {})
    const onChange = (e: Event) => {
      const d = (e as CustomEvent<{ companyId: string; logo: string | null }>).detail
      if (d?.companyId === companyId) setLogo(d.logo)
    }
    window.addEventListener(LOGO_CHANGED_EVENT, onChange)
    return () => {
      off = true
      window.removeEventListener(LOGO_CHANGED_EVENT, onChange)
    }
  }, [companyId])

  if (!logo) return null
  return (
    <Link
      href="/invoices/settings"
      title={companyName ? `Logo: ${companyName}` : 'Logo firmy'}
      className="sidebar-brand-text mt-4 flex group-data-[collapsible=icon]:hidden h-14 items-center justify-center rounded-xl bg-white p-2 shadow-sm ring-1 ring-black/5"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={logo} alt={companyName ?? 'Logo firmy'} className="max-h-full max-w-full object-contain" />
    </Link>
  )
}
