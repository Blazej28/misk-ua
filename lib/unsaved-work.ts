'use client'

/**
 * Niezapisane dane w otwartym formularzu przypisanym do firmy. Zmiana firmy (lib/context.tsx) pyta wtedy o zgodę, bo
 * formularz drugiej firmy otwiera się pusty.
 */
let current: { isDirty: () => boolean; message: string } | null = null

/** Zgłasza formularz; zwraca funkcję, która go wyrejestrowuje. */
export function watchUnsaved(isDirty: () => boolean, message: string): () => void {
  const mine = { isDirty, message }
  current = mine
  return () => {
    if (current === mine) current = null
  }
}

/** true = można zmienić firmę (nic nie przepadnie albo osoba się zgodziła). */
export const confirmLosingWork = (): boolean => !current?.isDirty() || window.confirm(current.message)
