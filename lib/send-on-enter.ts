import type { KeyboardEvent } from 'react'

/**
 * Czy naciśnięcie klawisza w polu wiadomości ma ją wysłać (jak w komunikatorach):
 * - Enter wysyła, Shift+Enter daje nową linię (Ctrl/Cmd+Enter też wysyła),
 * - nie w trakcie składania znaków (IME, np. polskie znaki na niektórych klawiaturach),
 * - na telefonie i małym tablecie (ekran dotykowy bez myszy) Enter zostaje nową linią, wysyła się przyciskiem.
 */
export function isSendEnter(
  e: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'altKey' | 'ctrlKey' | 'metaKey'> & {
    nativeEvent?: { isComposing?: boolean }
  },
  isTouch = isTouchOnly(),
): boolean {
  if (e.key !== 'Enter' || e.nativeEvent?.isComposing) return false
  if (e.ctrlKey || e.metaKey) return true
  if (e.shiftKey || e.altKey) return false
  return !isTouch
}

export function isTouchOnly(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  // laptop z ekranem dotykowym bywa zgłaszany jako „dotykowy”; na dużym ekranie zakładamy klawiaturę
  return (
    window.matchMedia('(pointer: coarse)').matches &&
    !window.matchMedia('(any-pointer: fine)').matches &&
    window.matchMedia('(max-width: 1024px)').matches
  )
}
