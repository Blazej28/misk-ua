'use client'

import { useEffect, useState } from 'react'
import type { ContactSuggestion } from '@/lib/mail/contacts-core'

/**
 * Podpowiedzi adresów dla pola odbiorców (GET /api/poczta/contacts): adresy, na które osoba pisała (sent > 0, wyżej),
 * nadawcy i adresaci z jej skrzynek oraz – z companyId – nadawcy maili na adres MiSK firmy. q = wpisywany fragment.
 */
export function useRecipientSuggestions(
  q: string,
  {
    companyId,
    enabled = true,
    exclude = [],
  }: { companyId?: string | null; enabled?: boolean; exclude?: string[] } = {},
): ContactSuggestion[] {
  const [items, setItems] = useState<ContactSuggestion[]>([])
  const skip = exclude.map(e => e.toLowerCase()).join(',')
  useEffect(() => {
    if (!enabled) return
    let off = false
    const t = setTimeout(() => {
      const qs = new URLSearchParams({ q })
      if (companyId) qs.set('companyId', companyId)
      fetch(`/api/poczta/contacts?${qs}`, { cache: 'no-store' })
        .then(r => (r.ok ? r.json() : null))
        .then((j: { contacts?: ContactSuggestion[] } | null) => {
          if (off) return
          const used = new Set(skip.split(',').filter(Boolean))
          setItems((j?.contacts ?? []).filter(c => !used.has(c.email)))
        })
        .catch(() => !off && setItems([]))
    }, 150)
    return () => {
      off = true
      clearTimeout(t)
    }
  }, [q, companyId, enabled, skip])
  return enabled ? items : []
}
