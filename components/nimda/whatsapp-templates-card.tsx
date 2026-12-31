'use client'

import { useCallback, useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'

type Template = { key: string; name: string; status: string; rejected_reason: string | null }

const STATUS: Record<string, string> = {
  APPROVED: 'zatwierdzony',
  PENDING: 'czeka na zatwierdzenie przez Meta',
  REJECTED: 'odrzucony przez Meta',
  PAUSED: 'wstrzymany przez Meta',
  MISSING: 'niezgłoszony',
}

/**
 * Szablony WhatsApp MiSKi w Meta: bez zatwierdzonego szablonu Meta odrzuca wiadomość do osoby,
 * która nie pisała w ciągu 24 h (błąd #132001), a wiadomość czeka w kolejce.
 */
export function WhatsAppTemplatesCard() {
  const [templates, setTemplates] = useState<Template[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const call = useCallback(async (method: 'GET' | 'POST') => {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch('/api/whatsapp/meta-templates', { method, cache: 'no-store' })
      const json = await res.json().catch(() => ({}))
      if (!res.ok || !Array.isArray(json.templates)) throw new Error(json.error || 'Meta nie odpowiedziała')
      setTemplates(json.templates as Template[])
      const failed = Object.values((json.created ?? {}) as Record<string, { ok?: boolean }>).filter(c => !c?.ok).length
      if (failed) setError(`Meta nie przyjęła szablonów: ${failed}. Spróbuj ponownie później.`)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }, [])

  useEffect(() => {
    void call('GET')
  }, [call])

  const missing = (templates ?? []).filter(t => t.status === 'MISSING').length
  return (
    <section className="rounded-lg border">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b p-3">
        <div>
          <div className="text-sm font-medium">Szablony WhatsApp w Meta</div>
          <p className="text-xs text-muted-foreground">
            Bez zatwierdzonego szablonu wiadomość do osoby, która nie pisała w ciągu 24 godzin, czeka w kolejce.
          </p>
        </div>
        {missing > 0 && (
          <Button size="sm" onClick={() => void call('POST')} disabled={busy}>
            {busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
            Zgłoś brakujące szablony ({missing})
          </Button>
        )}
      </div>
      {error && <p className="p-3 text-sm text-destructive">{error}</p>}
      {!templates && busy && <p className="p-3 text-sm text-muted-foreground">Sprawdzam w Meta…</p>}
      {templates && (
        <ul className="divide-y text-sm">
          {templates.map(t => (
            <li key={t.key} className="flex flex-wrap justify-between gap-2 p-3">
              <span className="font-mono text-xs">{t.name}</span>
              <span className={t.status === 'APPROVED' ? 'text-green-700' : 'text-amber-700'}>
                {STATUS[t.status] ?? t.status}
                {t.rejected_reason && t.rejected_reason !== 'NONE' ? ` (${t.rejected_reason})` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
