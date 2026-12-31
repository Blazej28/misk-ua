'use client'

import { useCallback, useEffect, useState } from 'react'
import { Lock, MessageSquare } from 'lucide-react'
import type { CommentCounts, CommentTarget } from '@/lib/comments/core'

/** Liczniki komentarzy dla listy (jedno zapytanie na listę). */
export function useCommentCounts(companyId: string | null | undefined, type: CommentTarget) {
  const [counts, setCounts] = useState<Record<string, CommentCounts>>({})
  const reload = useCallback(async () => {
    if (!companyId) return
    const res = await fetch(`/api/comments/counts?company_id=${companyId}&type=${type}`).catch(() => null)
    if (!res?.ok) return
    const json = await res.json().catch(() => ({}))
    setCounts(json.counts ?? {})
  }, [companyId, type])
  useEffect(() => {
    reload()
  }, [reload])
  return { counts, reload }
}

/** Dymek z liczbą komentarzy (i osobno wewnętrznych) przy pozycji listy. Brak komentarzy = nic. */
export function CommentCount({ counts }: { counts?: CommentCounts }) {
  if (!counts || (!counts.client && !counts.internal)) return null
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[11px] font-normal text-muted-foreground"
      title={`Komentarze: ${counts.client} z klientem${counts.internal ? `, ${counts.internal} wewnętrzne` : ''}`}
    >
      <MessageSquare className="h-3 w-3" />
      {counts.client}
      {counts.internal > 0 && (
        <>
          <Lock className="ml-0.5 h-2.5 w-2.5 text-amber-700 dark:text-amber-400" />
          <span className="text-amber-700 dark:text-amber-400">{counts.internal}</span>
        </>
      )}
    </span>
  )
}
