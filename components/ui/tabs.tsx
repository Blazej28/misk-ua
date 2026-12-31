'use client'

import * as React from 'react'
import * as TabsPrimitive from '@radix-ui/react-tabs'

import { cn } from '@/lib/utils'
import { reportTabsElement } from '@/lib/activity/tracker'

/** Tekst z dzieci komponentu (polski oryginał, przed tłumaczeniem strony). */
function nodeText(node: React.ReactNode): string {
  if (node == null || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(nodeText).join(' ')
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) return nodeText(node.props.children)
  return ''
}

function Tabs({
  className,
  value,
  defaultValue,
  onValueChange,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Root>) {
  const ref = React.useRef<HTMLDivElement>(null)
  const [inner, setInner] = React.useState(defaultValue)
  const current = value ?? inner
  React.useEffect(() => {
    const el = ref.current
    const id = window.requestAnimationFrame(() => reportTabsElement(el, true))
    return () => window.cancelAnimationFrame(id)
  }, [current])
  React.useEffect(() => {
    const el = ref.current
    return () => reportTabsElement(el, false)
  }, [])
  return (
    <TabsPrimitive.Root
      ref={ref}
      data-slot="tabs"
      className={cn('flex flex-col gap-2', className)}
      value={value}
      defaultValue={defaultValue}
      onValueChange={v => {
        setInner(v)
        onValueChange?.(v)
      }}
      {...props}
    />
  )
}

function TabsList({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.List>) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      className={cn(
        'bg-muted/80 text-muted-foreground inline-flex h-10 w-fit max-w-full items-center justify-center rounded-xl max-md:justify-start max-md:overflow-x-auto max-md:[scrollbar-width:none] border border-border/70 p-1 shadow-[inset_0_1px_2px_oklch(0.25_0.05_262/0.05)]',
        className,
      )}
      {...props}
    />
  )
}

/**
 * Radix ustawia aria-controls na panel zakładki także wtedy, gdy strona używa zakładek tylko jako przełącznika
 * i panelu (TabsContent) nie ma w DOM – czytnik ekranu dostaje odnośnik donikąd (axe aria-valid-attr-value).
 * Aktywna zakładka bez panelu traci aria-controls; gdy panel się pojawi, atrybut wraca.
 */
function useValidAriaControls(ref: React.RefObject<HTMLButtonElement | null>) {
  React.useEffect(() => {
    const el = ref.current
    if (!el) return
    let controls = el.getAttribute('aria-controls')
    const check = () => {
      const current = el.getAttribute('aria-controls')
      if (current) controls = current
      if (!controls) return
      const exists = !!document.getElementById(controls)
      if (!exists && current) el.removeAttribute('aria-controls')
      else if (exists && !current) el.setAttribute('aria-controls', controls)
    }
    check()
    const mo = new MutationObserver(check)
    mo.observe(el, { attributes: true, attributeFilter: ['data-state', 'aria-controls'] })
    return () => mo.disconnect()
  }, [ref])
}

function TabsTrigger({ className, ref, ...props }: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  const own = React.useRef<HTMLButtonElement | null>(null)
  useValidAriaControls(own)
  const setRef = React.useCallback(
    (node: HTMLButtonElement | null) => {
      own.current = node
      if (typeof ref === 'function') ref(node)
      else if (ref) (ref as React.RefObject<HTMLButtonElement | null>).current = node
    },
    [ref],
  )
  return (
    <TabsPrimitive.Trigger
      ref={setRef}
      data-track-label={nodeText(props.children).replace(/\s+/g, ' ').trim().slice(0, 80) || undefined}
      data-slot="tabs-trigger"
      className={cn(
        "data-[state=active]:bg-background dark:data-[state=active]:text-foreground focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:outline-ring dark:data-[state=active]:border-input dark:data-[state=active]:bg-input/30 text-muted-foreground hover:text-foreground [&:not([data-state=active])]:hover:bg-hover data-[state=active]:text-foreground inline-flex h-full flex-1 items-center justify-center gap-1.5 rounded-lg border border-transparent px-3.5 py-1 text-sm font-medium whitespace-nowrap transition-all duration-200 data-[state=active]:shadow-[0_1px_2px_oklch(0.25_0.05_262/0.08),0_4px_12px_-4px_oklch(0.25_0.05_262/0.12)] focus-visible:ring-[3px] focus-visible:outline-1 disabled:pointer-events-none disabled:opacity-50 data-[state=active]:shadow-sm [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...props}
    />
  )
}

function TabsContent({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return <TabsPrimitive.Content data-slot="tabs-content" className={cn('flex-1 outline-none', className)} {...props} />
}

export { Tabs, TabsList, TabsTrigger, TabsContent }
