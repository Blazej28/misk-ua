import Link from 'next/link'
import { Button } from '@/components/ui/button'

/**
 * Pusta lista z pierwszym krokiem: co tu się pojawi i jeden–dwa przyciski, od czego zacząć.
 * Używane w komórce tabeli (TableCell colSpan) i w kartach.
 */
export function EmptyState({
  title,
  hint,
  actions = [],
}: {
  title: string
  hint?: string
  actions?: { label: string; href?: string; onClick?: () => void }[]
}) {
  return (
    <div className="flex flex-col items-center gap-2 py-4 text-center">
      <p className="font-medium text-foreground">{title}</p>
      {hint && <p className="max-w-md text-sm text-muted-foreground">{hint}</p>}
      {actions.length > 0 && (
        <div className="mt-1 flex flex-wrap justify-center gap-2">
          {actions.map((a, i) =>
            a.href ? (
              <Button key={a.label} asChild size="sm" variant={i === 0 ? 'default' : 'outline'}>
                <Link href={a.href}>{a.label}</Link>
              </Button>
            ) : (
              <Button key={a.label} size="sm" variant={i === 0 ? 'default' : 'outline'} onClick={a.onClick}>
                {a.label}
              </Button>
            ),
          )}
        </div>
      )}
    </div>
  )
}
