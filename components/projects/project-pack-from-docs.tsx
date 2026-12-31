'use client'

import { useState } from 'react'
import { FolderPlus, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { MiskaRichText } from '@/components/si-msk/miska-rich-text'
import { packReply, type PackAnalysis } from '@/lib/projects/file-pack-core'
import { ProjectPackCard, type PackCardState } from './project-pack-card'
import { analyzePackSources, type PackSourceRef } from './project-pack-client'

/**
 * Przycisk „Projekt z tego maila (MiSKa)” w podglądzie maila (Moje dokumenty → „Ostatnie maile”):
 * MiSKa czyta zapisane pliki maila, mówi, co w nich jest, i pyta: nowy projekt, dopisać do istniejącego
 * czy zostawić tylko w „Moich dokumentach”.
 */
export function ProjectPackFromDocs({
  companyId,
  documentIds,
  emailText,
  onNavigate,
}: {
  companyId: string
  documentIds: string[]
  emailText: string
  onNavigate?: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [data, setData] = useState<{ analysis: PackAnalysis; sources: PackSourceRef[] } | null>(null)
  const [state, setState] = useState<PackCardState>('pending')

  if (!documentIds.length) return null
  if (data)
    return (
      <div className="space-y-1 rounded-md border bg-muted/40 p-3 text-sm">
        <MiskaRichText text={packReply(data.analysis)} />
        <ProjectPackCard
          companyId={companyId}
          sources={data.sources}
          analysis={data.analysis}
          state={state}
          onDone={r => (r.state === 'cancelled' ? setData(null) : setState(r.state))}
          onNavigate={onNavigate}
        />
      </div>
    )
  return (
    <div className="space-y-1">
      <Button
        variant="outline"
        size="sm"
        disabled={busy}
        onClick={async () => {
          setBusy(true)
          setError(null)
          try {
            const sources: PackSourceRef[] = documentIds.map(id => ({ documentId: id }))
            setData({ sources, analysis: await analyzePackSources(companyId, sources, '', emailText) })
          } catch (e) {
            setError((e as Error).message)
          } finally {
            setBusy(false)
          }
        }}
      >
        {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <FolderPlus className="mr-1.5 h-4 w-4" />}
        {busy ? 'MiSKa czyta dokumenty…' : 'Projekt z tego maila (MiSKa)'}
      </Button>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  )
}
