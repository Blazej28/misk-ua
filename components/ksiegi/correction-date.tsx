'use client'

import { useState } from 'react'
import type { KpirRow } from '@/lib/kpir/book'

/** Data przychodu przy korekcie sprzedaży. Zapis po wyjściu z pola, żeby wpisywany rok nie przeniósł zapisu za wcześnie. */
export function CorrectionDate({ row, onSave }: { row: KpirRow; onSave: (date: string | null) => void }) {
  const saved = row.revenueDateOverride ?? ''
  const [value, setValue] = useState(saved)
  return (
    <label className="mt-1 flex flex-wrap items-center gap-1 text-[10px] text-muted-foreground print:hidden">
      Data przychodu korekty
      <input
        type="date"
        className="h-6 rounded border bg-transparent px-1 text-[10px]"
        title="Zwrot albo rabat: data korekty (puste pole). Korekta błędu: data przychodu z faktury pierwotnej, także w poprzednim roku."
        value={value}
        onChange={e => setValue(e.target.value)}
        onBlur={() => value !== saved && onSave(value || null)}
      />
    </label>
  )
}
