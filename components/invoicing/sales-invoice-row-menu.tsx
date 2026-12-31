'use client'

import { useState } from 'react'
import Link from 'next/link'
import {
  Ban,
  CheckCircle2,
  CircleDashed,
  CloudUpload,
  Copy,
  Download,
  Eye,
  FileCheck2,
  FileCode2,
  FilePen,
  Files,
  Gavel,
  Link2,
  Mail,
  MoreHorizontal,
  Pencil,
  Printer,
  Trash2,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { api, type SalesInvoiceListRow } from './api'
import { invoiceEditable } from '@/lib/invoicing/invoice-lock'
import { InvoiceEmailDialog, copyInvoiceShareLink } from './invoice-email-dialog'
import { isCorrectionKind } from '@/lib/invoicing/kinds'
import { todayInCountry } from '@/lib/today'

/** Statusy KSeF, przy których faktury nie wolno już edytować, anulować ani usunąć (zostaje korekta). */
export const KSEF_LOCKED = ['queued', 'sending', 'processing', 'accepted']

/** Czy z faktury można wystawić korektę (zaliczkową i końcową tylko z MiSK; korekta korekty = kolejna korekta pierwotnej). */
export const correctable = (r: SalesInvoiceListRow) =>
  r.status === 'issued' &&
  r.source !== 'archive' &&
  (r.kind === 'VAT' ||
    r.kind === 'UPR' ||
    ((r.source ?? 'app') === 'app' && (r.kind === 'ZAL' || r.kind === 'ROZ')) ||
    (isCorrectionKind(r.kind) && !!(r.corrected_invoice_id || r.corrected_ksef_number)))

/** „Wystaw ponownie”: nowy szkic z tym samym nabywcą i pozycjami (także z faktury pobranej z KSeF). */
export const copyHref = (r: Pick<SalesInvoiceListRow, 'id' | 'source'>) =>
  r.source === 'ksef' ? `/invoices/new?kopia=${r.id}&zrodlo=ksef` : `/invoices/new?kopia=${r.id}`

/** Adres nowej korekty; fakturę pobraną z KSeF wskazuje jej id albo (kolejna korekta) numer KSeF. */
export const correctionHref = (
  r: Pick<SalesInvoiceListRow, 'id' | 'kind' | 'source' | 'corrected_invoice_id' | 'corrected_ksef_number'>,
) => {
  if (r.source === 'ksef') return `/invoices/new?korekta=${r.id}&zrodlo=ksef`
  if (!isCorrectionKind(r.kind)) return `/invoices/new?korekta=${r.id}`
  return r.corrected_invoice_id
    ? `/invoices/new?korekta=${r.corrected_invoice_id}`
    : `/invoices/new?korekta=${encodeURIComponent(r.corrected_ksef_number ?? '')}&zrodlo=ksef`
}

/**
 * Menu „…” na końcu wiersza faktury sprzedaży (jak w programach do fakturowania):
 * wystaw ponownie, korekta, PDF, druk, e-mail, zapłata, duplikat, KSeF, usuwanie.
 * Faktury w KSeF (lub w drodze do KSeF) nie dają się edytować, anulować ani usunąć: tylko korekta.
 */
export function SalesInvoiceRowMenu({
  row: r,
  href,
  onTogglePaid,
  onSendKsef,
  onRemove,
  onKsefSkip,
  onChanged,
}: {
  row: SalesInvoiceListRow
  /** Strona podglądu faktury */
  href: string
  onTogglePaid: () => void
  /** Wysyłka tej jednej faktury do KSeF (tylko gdy można ją wysłać) */
  onSendKsef?: () => void
  /** Usuwanie (tylko faktury niewysłane do KSeF); bez tej funkcji pozycja się nie pokazuje */
  onRemove?: () => void
  /** „Nie wysyłaj do KSeF” (true) / „Wyślij jednak do KSeF” (false); bez tej funkcji pozycji nie ma */
  onKsefSkip?: (skip: boolean) => void
  /** Po zmianie na serwerze (np. anulowanie, wysłany e-mail): odśwież listę */
  onChanged: () => void
}) {
  const [emailOpen, setEmailOpen] = useState(false)
  const source = r.source ?? 'app'
  const app = source === 'app'
  const issued = r.status === 'issued'
  const locked = KSEF_LOCKED.includes(r.ksef_status)
  const inKsef = r.ksef_status === 'accepted' || (source === 'ksef' && !!r.ksef_number)
  const today = todayInCountry()
  const overdue = issued && r.kind !== 'PRO' && r.payment_status !== 'paid' && !!r.due_date && r.due_date < today
  const canPay = issued && (source !== 'archive' || !!r.payment_status)
  // Faktura z KSeF / archiwum otwiera się na swojej stronie (tam jest jej wydruk)
  const at = (akcja: string) => (app ? `${href}?akcja=${akcja}` : href)

  const downloadXml = async () => {
    const res = await fetch(`/api/invoicing/invoices/${r.id}/xml`)
    if (!res.ok) {
      const j = await res.json().catch(() => ({}))
      toast.error(j.errors?.join(' · ') || j.error || 'Nie udało się przygotować XML')
      return
    }
    const url = URL.createObjectURL(await res.blob())
    const a = document.createElement('a')
    a.href = url
    a.download = `${(r.number ?? 'faktura').replace(/[^\w.-]+/g, '_')}.xml`
    a.click()
    URL.revokeObjectURL(url)
  }

  const cancel = async () => {
    if (
      !window.confirm(
        `Anulować fakturę ${r.number ?? ''}? Numer zostanie zwolniony tylko w ewidencji, nie będzie użyty ponownie.`,
      )
    )
      return
    try {
      await api(`/api/invoicing/invoices/${r.id}/cancel`, { method: 'POST' })
      toast.success('Faktura anulowana')
      onChanged()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-muted-foreground hover:text-foreground data-[state=open]:bg-accent"
            aria-label="Akcje faktury"
            title="Akcje faktury: korekta, PDF, e-mail, zapłata, KSeF…"
          >
            <MoreHorizontal className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          <DropdownMenuLabel className="truncate text-xs font-normal text-muted-foreground">
            {r.number ?? 'Szkic faktury'}
          </DropdownMenuLabel>
          <DropdownMenuItem asChild>
            <Link href={href}>
              <Eye /> Podgląd
            </Link>
          </DropdownMenuItem>
          {app && invoiceEditable(r) && (
            <DropdownMenuItem asChild>
              <Link href={`/invoices/sales/${r.id}/edit`}>
                <Pencil /> Edytuj
              </Link>
            </DropdownMenuItem>
          )}
          {(app || source === 'ksef') && !isCorrectionKind(r.kind) && (
            <DropdownMenuItem asChild>
              <Link href={copyHref(r)} title="Nowa faktura z tym samym nabywcą i pozycjami, z dzisiejszą datą">
                <Copy /> Wystaw ponownie
              </Link>
            </DropdownMenuItem>
          )}
          {correctable(r) && (
            <DropdownMenuItem asChild>
              <Link href={correctionHref(r)}>
                <FilePen /> {isCorrectionKind(r.kind) ? 'Kolejna korekta' : 'Wystaw korektę'}
              </Link>
            </DropdownMenuItem>
          )}

          <DropdownMenuSeparator />
          <DropdownMenuItem asChild>
            <Link href={at('pdf')}>
              <Download /> Pobierz PDF
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href={at('druk')}>
              <Printer /> Drukuj
            </Link>
          </DropdownMenuItem>
          {app && issued && r.kind !== 'PRO' && !inKsef && (
            <DropdownMenuItem asChild>
              <Link
                href={at('duplikat')}
                title="Wydruk z oznaczeniem DUPLIKAT i dzisiejszą datą (gdy nabywca zgubił fakturę)"
              >
                <Files /> Duplikat
              </Link>
            </DropdownMenuItem>
          )}
          {app && issued && (
            <>
              <DropdownMenuItem onSelect={() => setEmailOpen(true)}>
                <Mail /> Wyślij e-mailem
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void copyInvoiceShareLink(r.id)}>
                <Link2 /> Kopiuj link do faktury
              </DropdownMenuItem>
            </>
          )}

          {(canPay || overdue) && <DropdownMenuSeparator />}
          {canPay && (
            <DropdownMenuItem onSelect={onTogglePaid}>
              {r.payment_status === 'paid' ? (
                <>
                  <CircleDashed /> Oznacz jako niezapłaconą
                </>
              ) : (
                <>
                  <CheckCircle2 /> Oznacz jako zapłaconą
                </>
              )}
            </DropdownMenuItem>
          )}
          {app && overdue && (
            <DropdownMenuItem asChild>
              <Link href={`/invoices/sales/${r.id}/wezwanie`}>
                <Gavel /> Wezwanie do zapłaty
              </Link>
            </DropdownMenuItem>
          )}

          {app && issued && r.kind !== 'PRO' && (
            <>
              <DropdownMenuSeparator />
              {onSendKsef && (
                <DropdownMenuItem onSelect={onSendKsef}>
                  <CloudUpload /> {r.ksef_status === 'not_sent' ? 'Wyślij do KSeF' : 'Wyślij ponownie do KSeF'}
                </DropdownMenuItem>
              )}
              {onKsefSkip &&
                (r.ksef_skipped_at ? (
                  <DropdownMenuItem
                    onSelect={() => onKsefSkip(false)}
                    title="Faktura wróci na pasek „Faktury poza KSeF”"
                  >
                    <CloudUpload /> Wyślij jednak do KSeF
                  </DropdownMenuItem>
                ) : (
                  <DropdownMenuItem
                    onSelect={() => onKsefSkip(true)}
                    title="Np. faktura archiwalna z innego programu, której nie da się już wysłać do KSeF"
                  >
                    <Ban /> Nie wysyłaj do KSeF
                  </DropdownMenuItem>
                ))}
              {r.ksef_status === 'accepted' && (
                <DropdownMenuItem asChild>
                  <Link href={href}>
                    <FileCheck2 /> Numer KSeF i UPO
                  </Link>
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onSelect={() => void downloadXml()}>
                <FileCode2 /> Pobierz XML FA(3)
              </DropdownMenuItem>
            </>
          )}
          {source === 'ksef' && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild>
                <Link href={href}>
                  <FileCheck2 /> Szczegóły w KSeF
                </Link>
              </DropdownMenuItem>
            </>
          )}

          {app && ((issued && !locked) || onRemove) && <DropdownMenuSeparator />}
          {app && issued && !locked && (
            <DropdownMenuItem onSelect={() => void cancel()}>
              <Ban /> Anuluj fakturę
            </DropdownMenuItem>
          )}
          {onRemove && (
            <DropdownMenuItem variant="destructive" onSelect={onRemove}>
              <Trash2 /> {r.status === 'draft' ? 'Usuń szkic' : 'Usuń'}
            </DropdownMenuItem>
          )}
          {app && locked && (
            <p className="px-2 py-1.5 text-[11px] leading-snug text-muted-foreground">
              Faktura jest w KSeF{r.ksef_status !== 'accepted' ? ' (w trakcie wysyłki)' : ''}: zmienisz ją już tylko
              korektą.
            </p>
          )}
          {app && issued && !locked && !invoiceEditable(r) && (
            <p className="px-2 py-1.5 text-[11px] leading-snug text-muted-foreground">
              Faktura jest wystawiona: zmienisz ją korektą albo anulujesz.
            </p>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {app && issued && (
        <InvoiceEmailDialog
          invoiceId={r.id}
          unpaid={r.payment_status !== 'paid'}
          open={emailOpen}
          onOpenChange={setEmailOpen}
          onSent={onChanged}
        />
      )}
    </>
  )
}
