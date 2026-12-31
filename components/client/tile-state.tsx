import { AlertTriangle, Loader2 } from 'lucide-react'

/** Kafel w karcie „Co trzeba zrobić”, gdy danych jeszcze nie ma albo nie udało się ich wczytać (nigdy 0 zł). */
export function TileState({ label, failed }: { label: string; failed: boolean }) {
  return (
    <div
      className="flex items-center gap-3 rounded-xl bg-white/[0.06] px-3 py-2.5 ring-1 ring-white/10"
      role={failed ? 'status' : undefined}
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/10">
        {failed ? (
          <AlertTriangle className="h-4 w-4 text-[oklch(0.85_0.15_75)]" aria-hidden />
        ) : (
          <Loader2 className="h-4 w-4 animate-spin text-white/60" aria-hidden />
        )}
      </span>
      <span className="flex min-w-0 flex-col">
        <span className={failed ? 'text-sm font-semibold text-white' : 'text-sm text-white/60'}>
          {failed ? label : `${label}…`}
        </span>
        {failed && <span className="text-xs text-white/70">Nie udało się wczytać. Odśwież stronę.</span>}
      </span>
    </div>
  )
}
