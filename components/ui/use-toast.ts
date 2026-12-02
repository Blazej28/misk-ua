'use client'

import { toast as sonner } from 'sonner'

/**
 * Zgodność ze starym API shadcn `useToast()`: komunikaty idą do Sonnera,
 * który jest zamontowany w app/layout.tsx (stary <Toaster> nie był nigdzie zamontowany,
 * więc te komunikaty wcześniej się nie pokazywały).
 */
type ToastInput = { title?: string; description?: string; variant?: 'default' | 'destructive' }

function toast({ title, description, variant }: ToastInput) {
  const message = title ?? description ?? ''
  const opts = title && description ? { description } : undefined
  if (variant === 'destructive') sonner.error(message, opts)
  else sonner.success(message, opts)
}

function useToast() {
  return { toast }
}

export { useToast, toast }
