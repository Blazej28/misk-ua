'use client'

/** Status VAT firmy: Tak / Nie. null = wykaz podatników VAT nie odpowiedział, użytkownik musi wybrać sam. */
export function VatPayerChoice({
  id,
  value,
  onChange,
}: {
  id: string
  value: boolean | null
  onChange: (v: boolean) => void
}) {
  return (
    <fieldset className="space-y-1">
      <legend className="text-sm font-medium">Czynny podatnik VAT</legend>
      <div className="flex h-10 items-center gap-4">
        {[true, false].map(v => (
          <label key={String(v)} className="flex items-center gap-2 text-sm">
            <input type="radio" name={id} checked={value === v} onChange={() => onChange(v)} />
            {v ? 'Tak' : 'Nie'}
          </label>
        ))}
      </div>
      {value === null && (
        <p role="alert" className="text-xs text-amber-700 dark:text-amber-400">
          Nie udało się sprawdzić statusu VAT w wykazie MF. Wybierz „Tak” albo „Nie”.
        </p>
      )}
    </fieldset>
  )
}
