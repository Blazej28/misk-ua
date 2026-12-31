import Link from 'next/link'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'

/** Wczytywanie karty rekordu albo ekranu; gdy się nie da (usunięty, zły link, brak uprawnień), powód i droga powrotna zamiast kółka bez końca. */
export function RecordLoading({ error, backHref }: { error: string | null; backHref?: string }) {
  if (!error)
    return (
      <div className="flex justify-center p-10">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-label="Wczytywanie" />
      </div>
    )
  return (
    <div className="space-y-4 p-10 text-center">
      <p className="text-sm">{error}</p>
      {backHref && (
        <Button asChild variant="outline">
          <Link href={backHref}>Wróć do listy</Link>
        </Button>
      )}
    </div>
  )
}
