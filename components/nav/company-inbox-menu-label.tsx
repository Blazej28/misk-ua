'use client'

import { useEffect, useState } from 'react'
import { Check, Copy, Mail } from 'lucide-react'
import { toast } from 'sonner'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

/** Adresy już pobrane (firma → adres), żeby menu nie mrugało przy każdym otwarciu */
const cache = new Map<string, string | null>()

const TEXTS = {
  label: 'Adres e-mail firmy',
  hint: 'To indywidualny adres Twojego konta firmowego. Wyślij albo przekaż na niego faktury i dokumenty – trafią do tej firmy w aplikacji.',
  copy: 'Kopiuj adres',
  copied: 'Skopiowano adres e-mail firmy',
  copyError: 'Nie udało się skopiować adresu',
}

/**
 * Menu konta (avatar w prawym górnym rogu): adres e-mail bieżącej firmy do przekazywania dokumentów
 * (<nazwa-firmy>@dokumenty…) z przyciskiem „Kopiuj”. Zmienia się razem z firmą w przełączniku.
 * Bez adresu (brak firmy albo brak dostępu do dokumentów) pokazuje e-mail osoby, jak wcześniej.
 */
export function CompanyInboxMenuLabel({ companyId, userEmail }: { companyId: string | null; userEmail: string }) {
  const [address, setAddress] = useState<string | null>(companyId ? cache.get(companyId) ?? null : null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    setAddress(companyId ? cache.get(companyId) ?? null : null)
    if (!companyId) return
    let alive = true
    // Treść menu montuje się przy każdym otwarciu – adres jest więc świeży także po zmianie w Ustawieniach
    fetch(`/api/documents/email-inbox?companyId=${encodeURIComponent(companyId)}&only=address`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then((d: { address?: string | null } | null) => {
        const a = d?.address ?? null
        cache.set(companyId, a)
        if (alive) setAddress(a)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [companyId])

  if (!address) return <span className="text-xs font-normal text-muted-foreground">{userEmail}</span>

  const copy = async (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    try {
      await navigator.clipboard.writeText(address)
      setCopied(true)
      toast.success(TEXTS.copied)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      toast.error(TEXTS.copyError)
    }
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div className="mt-1.5 rounded-lg border bg-muted/40 px-2 py-1.5">
          <div className="flex items-center gap-1 text-[11px] font-normal text-muted-foreground">
            <Mail className="h-3 w-3" />
            {TEXTS.label}
          </div>
          <div className="flex items-center gap-1.5">
            <span className="min-w-0 flex-1 break-all font-mono text-xs font-normal" data-no-i18n>
              {address}
            </span>
            <button
              type="button"
              onClick={copy}
              onPointerDown={e => e.stopPropagation()}
              aria-label={TEXTS.copy}
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border bg-background px-2 text-xs font-medium hover:bg-accent"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              Kopiuj
            </button>
          </div>
        </div>
      </TooltipTrigger>
      <TooltipContent side="left" className="max-w-[240px] text-xs">
        {TEXTS.hint}
      </TooltipContent>
    </Tooltip>
  )
}
