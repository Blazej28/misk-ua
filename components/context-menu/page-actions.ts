'use client'

import { useEffect, useRef } from 'react'

export interface ExtraAction {
  label: string
  run: () => void
}

const providers = new Set<() => ExtraAction[]>()

/** Dodatkowe pozycje menu pod prawym przyciskiem na tym ekranie (gdy nie ma ich jako przycisku przy tytule). */
export function useContextMenuActions(actions: ExtraAction[]) {
  const latest = useRef(actions)
  useEffect(() => {
    latest.current = actions
  })
  useEffect(() => {
    const get = () => latest.current
    providers.add(get)
    return () => {
      providers.delete(get)
    }
  }, [])
}

export const extraActions = () => [...providers].flatMap(get => get())
