'use client'

import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { api } from '@/components/invoicing/api'
import type { Overview } from './ui'

/** Dane panelu przechowalni (komplety, klienci, pojazdy, miejsca, opłaty, wizyty, wiadomości do wysłania). */
export function useOverview(companyId: string | undefined) {
  const [data, setData] = useState<Overview | null>(null)
  const [needsMigration, setNeedsMigration] = useState(false)
  const load = useCallback(() => {
    if (!companyId) return
    api<Overview>(`/api/przechowalnia/overview?company_id=${companyId}`)
      .then(setData)
      .catch(e => {
        if ((e as Error & { data?: { needsMigration?: boolean } }).data?.needsMigration) setNeedsMigration(true)
        else toast.error((e as Error).message)
      })
  }, [companyId])
  useEffect(() => {
    setData(null)
    load()
  }, [load])
  return { data, needsMigration, reload: load }
}
