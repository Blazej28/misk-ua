'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { FolderPlus, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { api } from './api'

interface ProjectInfo {
  project: { id: string; name: string } | null
  how: string | null
  suggestion: string | null
  options: { id: string; name: string }[]
}

/**
 * Projekt szkicu z protokołu: pokazuje rozpoznany projekt albo proponuje założenie nowego
 * (z nazwą budowy z protokołu) jednym kliknięciem, z automatycznym przypisaniem faktury.
 */
export function ProtocolProjectPanel({ invoiceId, onChange }: { invoiceId: string; onChange?: () => void }) {
  const [info, setInfo] = useState<ProjectInfo | null>(null)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      const r = await api<ProjectInfo>(`/api/invoicing/invoices/${invoiceId}/project`)
      setInfo(r)
      setName(r.suggestion ?? '')
    } catch {
      setInfo(null) // np. wyłączony moduł Projekty: panel się nie pokazuje
    }
  }, [invoiceId])
  useEffect(() => {
    load()
  }, [load])

  const send = async (body: Record<string, unknown>, ok: string) => {
    setBusy(true)
    try {
      await api(`/api/invoicing/invoices/${invoiceId}/project`, { method: 'POST', body: JSON.stringify(body) })
      toast.success(ok)
      await load()
      onChange?.()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (!info) return null

  if (info.project) {
    return (
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border bg-background/60 p-3">
        <span>
          Projekt:{' '}
          <Link href={`/invoices/projects/${info.project.id}`} className="font-medium text-primary hover:underline">
            {info.project.name}
          </Link>
          {info.how ? <span className="text-muted-foreground"> (rozpoznany {info.how})</span> : null}
        </span>
        <button
          type="button"
          className="text-xs text-muted-foreground hover:underline"
          disabled={busy}
          onClick={() => send({ project_id: null }, 'Odpięto projekt')}
        >
          Odepnij
        </button>
      </div>
    )
  }

  return (
    <div className="mt-3 space-y-2 rounded-md border bg-background/60 p-3">
      <p className="font-medium">
        {info.suggestion
          ? `Budowy „${info.suggestion}” nie ma na liście projektów`
          : 'Faktura nie jest przypisana do projektu'}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          value={name}
          onChange={e => setName(e.target.value)}
          placeholder="Nazwa nowego projektu"
          className="h-9 w-full sm:w-64"
          maxLength={200}
          aria-label="Nazwa nowego projektu"
        />
        <Button
          size="sm"
          disabled={busy || !name.trim()}
          onClick={() =>
            send({ create: true, name: name.trim() }, `Założono projekt „${name.trim()}” i dodano do niego fakturę`)
          }
        >
          {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FolderPlus className="mr-2 h-4 w-4" />}
          Utwórz projekt i dodaj fakturę
        </Button>
      </div>
      {info.options.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
          <span>albo przypisz do istniejącego:</span>
          <select
            className="h-9 max-w-full rounded-md border bg-background px-2 text-sm text-foreground"
            value=""
            disabled={busy}
            onChange={e => e.target.value && send({ project_id: e.target.value }, 'Przypisano fakturę do projektu')}
          >
            <option value="">wybierz projekt…</option>
            {info.options.map(p => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  )
}
