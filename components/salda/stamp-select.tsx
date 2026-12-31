import Link from 'next/link'
import { Label } from '@/components/ui/label'
import { selectCls, type StampOption } from './api'

/** Pieczątka lub podpis firmy na piśmie (z Ustawień → „Pieczątki i podpisy”). */
export function StampSelect({
  stamps,
  value,
  onChange,
}: {
  stamps: StampOption[]
  value: string
  onChange: (v: string) => void
}) {
  return (
    <div>
      <Label className="text-xs" htmlFor="salda-stamp">
        Pieczątka lub podpis firmy
      </Label>
      <select id="salda-stamp" className={selectCls} value={value} onChange={e => onChange(e.target.value)}>
        <option value="">bez pieczątki – miejsce na podpis</option>
        {stamps.map(s => (
          <option key={s.id} value={s.id}>
            {s.label}
          </option>
        ))}
      </select>
      {!stamps.length && (
        <p className="mt-1 text-xs text-muted-foreground">
          Skan pieczątki dodasz w{' '}
          <Link href="/settings/pieczatki" className="text-primary underline">
            Pieczątki i podpisy
          </Link>
          .
        </p>
      )}
    </div>
  )
}
