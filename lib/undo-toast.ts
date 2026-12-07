import { toast } from 'sonner'
import { UNDO_TEXTS } from '@/lib/undo-texts'

/** Jak długo widać powiadomienie z przyciskiem „Cofnij” (ms). */
export const UNDO_WINDOW_MS = 10_000

/**
 * Wspólny mechanizm cofania zmian: powiadomienie z przyciskiem „Cofnij”.
 * `undo` wykonuje odwrotną zmianę (np. wywołuje API z poprzednim stanem); można je kliknąć raz.
 * Użycie: toastWithUndo('Oznaczono jako zapłaconą', () => api(...)).
 */
export function toastWithUndo(
  message: string,
  undo: () => Promise<unknown> | unknown,
  opts: { undoLabel?: string; undoneMessage?: string; duration?: number } = {},
) {
  let used = false
  return toast.success(message, {
    duration: opts.duration ?? UNDO_WINDOW_MS,
    action: {
      label: opts.undoLabel ?? UNDO_TEXTS.undo,
      onClick: async () => {
        if (used) return
        used = true
        try {
          await undo()
          toast.success(opts.undoneMessage ?? UNDO_TEXTS.undone)
        } catch (e) {
          used = false
          toast.error(`${UNDO_TEXTS.failed}: ${(e as Error).message}`)
        }
      },
    },
  })
}
