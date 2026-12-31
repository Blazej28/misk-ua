'use client'

import { useState } from 'react'
import { Check, Copy } from 'lucide-react'

/** Wiersz danych do przelewu z przyciskiem „Kopiuj”. */
export function CopyRow({
  label,
  value,
  copyValue,
  mono,
}: {
  label: string
  value: string
  copyValue?: string
  mono?: boolean
}) {
  const [done, setDone] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(copyValue ?? value)
      setDone(true)
      setTimeout(() => setDone(false), 1500)
    } catch {}
  }
  return (
    <div className="flex items-start justify-between gap-3 border-b border-neutral-200 py-2.5 last:border-0">
      <div className="min-w-0">
        <p className="text-xs text-neutral-500">{label}</p>
        <p className={`break-words font-medium ${mono ? 'font-mono' : ''}`}>{value}</p>
      </div>
      <button
        type="button"
        onClick={copy}
        className="inline-flex shrink-0 items-center gap-1 rounded-md border border-neutral-300 px-2 py-1 text-xs text-neutral-700 hover:bg-neutral-100"
      >
        {done ? <Check className="h-3.5 w-3.5 text-green-700 dark:text-green-400" /> : <Copy className="h-3.5 w-3.5" />}
        {done ? 'Скопійовано' : 'Копіювати'}
      </button>
    </div>
  )
}
