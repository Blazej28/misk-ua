'use client'

import { useState } from 'react'

/** „Przypnij do biura”: firma zalogowanej osoby dostaje polecającą księgową jako główną księgową. */
export function AttachCompanyButton({
  code,
  companyId,
  attached,
}: {
  code: string
  companyId: string
  attached: boolean
}) {
  const [state, setState] = useState<'idle' | 'busy' | 'done'>(attached ? 'done' : 'idle')
  const [error, setError] = useState<string | null>(null)
  if (state === 'done') return <span className="text-sm font-medium text-emerald-700">Przypięta do biura ✓</span>
  return (
    <span className="flex flex-col items-end gap-1">
      <button
        type="button"
        disabled={state === 'busy'}
        onClick={async () => {
          setState('busy')
          setError(null)
          try {
            const r = await fetch(`/api/polecenie/${encodeURIComponent(code)}`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ companyId }),
            })
            const j = await r.json().catch(() => ({}))
            if (!r.ok) throw new Error(j.error || 'Nie udało się przypiąć firmy')
            setState('done')
          } catch (e) {
            setError((e as Error).message)
            setState('idle')
          }
        }}
        className="rounded-lg bg-emerald-700 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
      >
        {state === 'busy' ? 'Przypinam…' : 'Przypnij do biura'}
      </button>
      {error && <span className="text-xs text-red-600">{error}</span>}
    </span>
  )
}
