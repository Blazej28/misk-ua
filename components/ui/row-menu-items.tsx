'use client'

import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu'
import { Copy, SquareArrowOutUpRight } from 'lucide-react'
import { toast } from 'sonner'

const ITEM =
  'focus:bg-accent focus:text-accent-foreground [&_svg]:text-muted-foreground relative flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-hidden select-none [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0'

export function NewTabItem({ href }: { href: string }) {
  return (
    <DropdownMenuPrimitive.Item asChild className={ITEM}>
      <a href={href} target="_blank" rel="noopener">
        <SquareArrowOutUpRight /> Otwórz w nowej karcie
      </a>
    </DropdownMenuPrimitive.Item>
  )
}

export function CopyItem({ text }: { text: string }) {
  return (
    <DropdownMenuPrimitive.Item
      className={ITEM}
      onSelect={() =>
        void navigator.clipboard.writeText(text).then(
          () => toast.success('Skopiowano'),
          () => toast.error('Nie udało się skopiować'),
        )
      }
    >
      <Copy /> <span>Kopiuj</span>
      <span data-no-i18n className="min-w-0 truncate text-muted-foreground">
        {text}
      </span>
    </DropdownMenuPrimitive.Item>
  )
}
