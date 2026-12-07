'use client'

import { useState } from 'react'
import { featuresTextPath, type FeaturesAudience } from '@/lib/marketing/features-types'

/** Przycisk „Kopiuj …”: pobiera wersję tekstową listy funkcji i kopiuje ją do schowka. */
export function FeaturesCopyButton({
  audience,
  label,
  copied,
  error,
  className,
}: {
  audience: FeaturesAudience
  label: string
  copied: string
  error: string
  className?: string
}) {
  const [state, setState] = useState<'idle' | 'ok' | 'err'>('idle')
  async function copy() {
    try {
      const res = await fetch(featuresTextPath(audience))
      if (!res.ok) throw new Error(String(res.status))
      await navigator.clipboard.writeText(await res.text())
      setState('ok')
    } catch {
      setState('err')
    }
    setTimeout(() => setState('idle'), 2500)
  }
  return (
    <button type="button" className={className} onClick={copy} aria-live="polite">
      {state === 'ok' ? `✓ ${copied}` : state === 'err' ? error : label}
    </button>
  )
}
