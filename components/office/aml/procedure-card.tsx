'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { CheckCircle2, ExternalLink, FileText, Loader2, TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { AML_T } from '@/lib/aml/texts'
import type { ProcedureLaw } from '@/lib/aml/procedure-server'
import { amlApi, fmtDay } from './aml-ui'

const T = AML_T.office
interface Data {
  law: ProcedureLaw
  versions: { id: string; version: number; adopted_at: string }[]
  state: 'none' | 'current' | 'outdated'
  responsible: string | null
}
const eliUrl = (eli: string) => `https://eli.gov.pl/eli/${eli}/ogl`

/** Procedura AML: MiSK pilnuje zmian ustawy, pokazuje je i daje nową wersję do zatwierdzenia. */
export function ProcedureCard({ office, onChange }: { office: string | null; onChange: () => void }) {
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const q = office ? `office=${encodeURIComponent(office)}` : ''
  const load = useCallback(() => {
    setError(null)
    amlApi<Data>(`/api/office/aml/procedure${q ? `?${q}` : ''}`)
      .then(setData)
      .catch(e => setError((e as Error).message))
  }, [q])
  useEffect(load, [load])

  const adopt = async () => {
    if (!data) return
    setBusy(true)
    try {
      await amlApi('/api/office/aml', {
        method: 'POST',
        body: JSON.stringify({ office, action: 'adopt_procedure', key: data.law.key }),
      })
      toast.success(T.procAdopted)
      onChange()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
      load()
    }
  }
  const view = (id?: string) => `/biuro/aml/procedura?${[q, id ? `wersja=${id}` : ''].filter(Boolean).join('&')}`

  if (error) return <p className="text-sm text-red-700 dark:text-red-300">{error}</p>
  if (!data) return <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
  const { law, versions, state } = data
  return (
    <div className="space-y-3 rounded-md border p-3 text-sm">
      <p className="font-semibold">{T.procTitle}</p>
      <p className="text-xs text-muted-foreground">{T.procHint}</p>
      {state === 'current' && (
        <p className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0" /> {T.procCurrent}
        </p>
      )}
      {state === 'outdated' && (
        <p className="flex items-center gap-2 font-medium text-amber-700 dark:text-amber-400">
          <TriangleAlert className="h-4 w-4 shrink-0" /> {T.procOutdated}
        </p>
      )}
      {state === 'none' && <p>{T.procNone}</p>}
      {state !== 'current' &&
        law.changes.map(c => (
          <details key={c.unit} className="rounded border p-2">
            <summary className="cursor-pointer">
              {c.unit} · {T.procTextFrom} {fmtDay(c.date)}
            </summary>
            {c.removed.length > 0 && (
              <>
                <p className="mt-2 text-xs font-medium">{T.procWas}</p>
                {c.removed.map((x, i) => (
                  <p key={i} className="text-muted-foreground line-through">
                    {x}
                  </p>
                ))}
              </>
            )}
            {c.added.length > 0 && (
              <>
                <p className="mt-2 text-xs font-medium">{T.procIs}</p>
                {c.added.map((x, i) => (
                  <p key={i}>{x}</p>
                ))}
              </>
            )}
          </details>
        ))}
      <div className="flex flex-wrap gap-2">
        {state !== 'current' && (
          <Button size="sm" onClick={adopt} disabled={busy || !data.responsible}>
            {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
            {state === 'outdated' ? T.procAdoptNew : T.procAdopt}
          </Button>
        )}
        <Button asChild size="sm" variant="outline">
          <Link href={view(state === 'current' ? versions[0].id : undefined)} target="_blank">
            <FileText className="mr-1 h-4 w-4" /> {T.procOpen}
          </Link>
        </Button>
      </div>
      {state !== 'current' && !data.responsible && (
        <p className="text-xs text-amber-700 dark:text-amber-400">{T.procNeedPerson}</p>
      )}
      {law.upcoming.length > 0 && (
        <div className="space-y-1">
          <p className="text-xs font-medium">{T.procUpcoming}</p>
          {law.upcoming.map(u => (
            <p key={u.eli} className="text-xs text-muted-foreground">
              <a href={eliUrl(u.eli)} target="_blank" rel="noreferrer" className="underline">
                {fmtDay(u.date)} <ExternalLink className="inline h-3 w-3" />
              </a>{' '}
              <span>{u.note}</span>
            </p>
          ))}
        </div>
      )}
      {versions.length > 0 && (
        <div className="space-y-1">
          <p className="text-xs font-medium">{T.procVersions}</p>
          {versions.map(v => (
            <p key={v.id} className="text-xs">
              <Link href={view(v.id)} target="_blank" className="underline">
                {T.procVersion} {v.version}
              </Link>{' '}
              · {fmtDay(v.adopted_at)}
            </p>
          ))}
        </div>
      )}
    </div>
  )
}
