'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { LOGO_CHANGED_EVENT } from '@/components/invoicing/company-logo-card'
import { displayCompanyName } from '@/lib/company/display-name'
import { companyInitials, logoTone } from '@/lib/company/logo'
import { cn } from '@/lib/utils'

/** Adresy logo (firma → adres miniatury) wczytane raz na osobę; wspólne dla przełącznika i listy firm. */
type Logos = Record<string, string>
const cache = new Map<string, Promise<Logos>>()

function loadLogos(userId: string): Promise<Logos> {
  const saved = cache.get(userId)
  if (saved) return saved
  const p = fetch('/api/companies/logos', { cache: 'no-store' })
    .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .then((d: { logos?: Record<string, string> }) =>
      Object.fromEntries(Object.entries(d.logos ?? {}).map(([id, v]) => [id, `/api/companies/logos/${id}?v=${v}`])),
    )
    .catch(() => {
      cache.delete(userId) // następne wejście spróbuje ponownie
      return {}
    })
  cache.set(userId, p)
  return p
}

/** Logo firm tej osoby. Zmiana logo w Ustawieniach faktur widać od razu, bez odświeżania strony. */
export function useCompanyLogos(userId?: string | null): Logos {
  const [logos, setLogos] = useState<Logos>({})
  useEffect(() => {
    if (!userId) return setLogos({})
    let off = false
    void loadLogos(userId).then(l => !off && setLogos(l))
    const onChange = (e: Event) => {
      const d = (e as CustomEvent<{ companyId: string; logo: string | null }>).detail
      if (!d?.companyId) return
      setLogos(prev => {
        const next = { ...prev }
        if (d.logo) next[d.companyId] = d.logo
        else delete next[d.companyId]
        cache.set(userId, Promise.resolve(next))
        return next
      })
    }
    window.addEventListener(LOGO_CHANGED_EVENT, onChange)
    return () => {
      off = true
      window.removeEventListener(LOGO_CHANGED_EVENT, onChange)
    }
  }, [userId])
  return logos
}

/** Pole z logo firmy na białym tle; bez logo – `fallback`, a gdy go nie podano, inicjały na stałym kolorze firmy. */
export function CompanyLogo({
  src,
  company,
  className,
  fallback,
}: {
  src?: string
  company: { id: string; name: string }
  className?: string
  fallback?: ReactNode
}) {
  const [failed, setFailed] = useState<string>()
  if (src && failed !== src)
    return (
      <span
        data-company-logo="image"
        className={cn(
          'flex shrink-0 items-center justify-center overflow-hidden rounded-md bg-white p-1 ring-1 ring-black/10',
          className,
        )}
      >
        {/* Nazwa firmy stoi obok, więc obrazek jest ozdobą dla czytnika ekranu */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={src}
          alt=""
          loading="lazy"
          className="max-h-full max-w-full object-contain"
          onError={() => setFailed(src)}
        />
      </span>
    )
  if (fallback !== undefined) return <>{fallback}</>
  return (
    <span
      aria-hidden
      data-company-logo="initials"
      data-no-i18n
      className={cn(
        'flex shrink-0 items-center justify-center rounded-md text-xs font-semibold',
        logoTone(company.id),
        className,
      )}
    >
      {companyInitials(displayCompanyName(company.name))}
    </span>
  )
}
