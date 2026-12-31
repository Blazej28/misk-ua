'use client'

import { APP_LOCALE } from '@/lib/country'
import { StickyXScroll } from '@/components/ui/sticky-x-scroll'

import Link from 'next/link'
import { canReportNotMine } from '@/lib/ksef/not-mine-core'
import { innerLinkProps, rowLinkHandlers } from '@/lib/list-scroll'
import { ApprovalBadge } from '@/components/approvals/approval-badge'
import { CommentCount } from '@/components/comments/comment-count'
import type { CommentCounts } from '@/lib/comments/core'
import { Checkbox } from '@/components/ui/checkbox'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { KsefImportedInvoice } from '@/lib/types'
import { PAID_ROW } from '@/components/invoicing/paid-pill'
import { PaidStatusMenu } from '@/components/invoicing/paid-status-menu'
import { PAID_TEXTS } from '@/lib/invoicing/paid-status-texts'
import { settledByOffset } from '@/lib/invoicing/offset'
import {
  MoreHorizontal,
  Download,
  Trash2,
  ChevronDown,
  ChevronRight,
  Sparkles,
  Eye,
  Landmark,
  CheckCircle2,
  CircleDashed,
  Camera,
  Coins,
  Mail,
  HandCoins,
  Send,
  Undo2,
  FileCheck,
  FileX2,
  ArrowLeftRight,
  AlertTriangle,
  UserRound,
} from 'lucide-react'
import { PurchasePayDialog } from '@/components/invoicing/purchase-pay-dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react'
import { type CategoryRow } from '@/components/invoicing/category-ui'
import { DictSelect } from '@/components/invoicing/dict-select'
import { spreadText } from '@/components/invoicing/cost-spread-ui'
import { isSpreadMode, resolveSpread } from '@/lib/reports/cost-spread'
import { ProjectSelect, type ProjectChoice } from '@/components/invoicing/project-select'
import { sellerKey, remaining } from '@/lib/invoicing/purchase-due-core'
import { currencyLabel, isForeignCurrency, plnNote, toPln } from '@/lib/ksef/fx-display'
import { NO_STATEMENT_NOTE, REFUND_NOTE, SPOT_METHOD_LABEL, type SpotMethod } from '@/lib/invoicing/paid-on-spot-core'
import { InvoiceLinesSplit } from './invoice-lines-split'
import { RefundPersonSelect } from '@/components/invoicing/refund-person-select'
import type { RefundPerson } from '@/lib/invoicing/refunds-core'
import { PrivatePurchaseNote } from '@/components/invoicing/private-purchase-note'
import { PRIVATE_TEXTS as PT } from '@/lib/invoicing/private-purchase-texts'
import { MD_T } from '@/lib/invoicing/misk-delivery-texts'
import { PO } from '@/lib/hr/person-overlap/texts'

/** Klucz localStorage: faktury „KILKA” z rozwiniętą listą pozycji */
const EXPANDED_KEY = 'tsk:invoice-lines-open'

/** Dzisiejsza data lokalnie (YYYY-MM-DD). */
const localToday = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const dayDiff = (iso: string, today: string) =>
  Math.round((Date.parse(iso + 'T12:00:00Z') - Date.parse(today + 'T12:00:00Z')) / 86_400_000)
const plDate = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`
function dueTone(iso: string | null | undefined, today: string, paid: boolean) {
  if (!iso || paid) return 'text-muted-foreground'
  const d = dayDiff(iso, today)
  if (d < 0) return 'font-medium text-red-600 dark:text-red-400'
  if (d <= 7) return 'font-medium text-amber-700 dark:text-amber-400'
  return 'text-muted-foreground'
}
function dueWhen(iso: string, today: string) {
  const d = dayDiff(iso, today)
  if (d === 0) return 'dziś'
  if (d === 1) return 'jutro'
  if (d > 1) return `za ${d} dni`
  return `${-d} dni po terminie`
}

/** Tekst w wierszu jako link do faktury (bez zmiany wyglądu); zwykły klik obsługuje wiersz. */
function RowLink({
  href,
  children,
  className,
  title,
}: {
  href?: string
  children: ReactNode
  className?: string
  title?: string
}) {
  if (!href)
    return (
      <span className={className} title={title}>
        {children}
      </span>
    )
  return (
    <a
      href={href}
      {...innerLinkProps}
      className={`text-inherit no-underline hover:underline ${className ?? ''}`}
      title={title}
    >
      {children}
    </a>
  )
}

interface InvoiceTableProps {
  invoices: KsefImportedInvoice[]
  /** Liczniki komentarzy (dymek przy numerze faktury) */
  commentCounts?: Record<string, CommentCounts>
  selectedIds: Set<string>
  onSelectionChange: (ids: Set<string>) => void
  onRowClick: (invoice: KsefImportedInvoice) => void
  /** Adres faktury: numer, kontrahent i kwota są linkami (prawy przycisk → „Otwórz w nowej karcie”, Ctrl/Cmd+klik, środkowy przycisk) */
  rowHref?: (invoice: KsefImportedInvoice) => string
  onDelete: (id: string) => void
  isLoading?: boolean
  /** Lista o stałym typie: Subject2 (zakupy) ukrywa nabywcę, Subject1 (sprzedaż) sprzedawcę; obie ukrywają kolumnę Typ */
  fixedSubjectType?: 'Subject1' | 'Subject2'
  /** Gdy podane: kolumna Płatność (klik zmienia zapłacona / do zapłaty) zamiast Status */
  onTogglePaid?: (invoice: KsefImportedInvoice) => void
  /** Ustawienie statusu z menu przy znaczku (z „Cofnij”); bez tego używa onTogglePaid. */
  onSetPaid?: (invoice: KsefImportedInvoice, paid: boolean) => void
  /** „Zapłacono częściowo…” – okno z kwotą */
  onPartialPaid?: (invoice: KsefImportedInvoice) => void
  /** „Rozliczona kompensatą / potrąceniem…” */
  onOffset?: (invoice: KsefImportedInvoice) => void
  /** „Zleć do zapłaty” / „Cofnij zlecenie zapłaty” (zakupy): zleca administrator lub pracownik, płaci właściciel */
  onPayRequest?: (invoice: KsefImportedInvoice, request: boolean) => void
  /** Karta bez pokrycia na wyciągu: „zwrócono” / „do zwrotu” */
  onRefundChange?: (invoice: KsefImportedInvoice, refund: 'to_refund' | 'refunded' | null) => void
  /** Lista „Komu zwrócić” (zakupy do zwrotu pracownikowi) */
  refundPeople?: RefundPerson[]
  onRefundToChange?: (invoice: KsefImportedInvoice, key: string | null) => void
  /** „To nie moja faktura” (zakup z KSeF, który nie dotyczy firmy) */
  onNotMine?: (invoice: KsefImportedInvoice) => void
  /** Prywatny zakup z pieniędzy firmy: oznacz / cofnij / rozliczone / znów do zwrotu */
  onPrivate?: (invoice: KsefImportedInvoice, action: 'mark' | 'unmark' | 'settled' | 'owed') => void
  /** Czyj to prywatny zakup (lista osób jak „Komu zwrócić?”) */
  onPrivateWho?: (invoice: KsefImportedInvoice, key: string | null) => void
  /** Gdy podane: kolumna Kategoria z wyborem kategorii kosztu */
  categories?: CategoryRow[]
  onCategoryChange?: (invoice: KsefImportedInvoice, categoryId: string | null) => void
  /** Gdy podane i niepuste: pod kategorią wybór zakresu prac */
  scopes?: CategoryRow[]
  onScopeChange?: (invoice: KsefImportedInvoice, scopeId: string | null) => void
  /** Gdy podane i niepuste: wybór sklepu */
  stores?: CategoryRow[]
  onStoreChange?: (invoice: KsefImportedInvoice, storeId: string | null) => void
  /** Gdy podane: pod kategorią wybór projektu (pusto = koszt ogólny) z „+ Dodaj projekt…” */
  projects?: ProjectChoice[]
  onProjectChange?: (invoice: KsefImportedInvoice, projectId: string | null) => void
  onProjectCreate?: (invoice: KsefImportedInvoice, name: string) => Promise<unknown>
  /** Gdy podane: w wyborze projektu opcja „KILKA” — pod fakturą lista pozycji z osobnym projektem i kategorią */
  onSplit?: (invoice: KsefImportedInvoice) => Promise<unknown>
  /** Tworzy projekt (bez przypisania) — dla pozycji faktury podzielonej */
  onCreateProject?: (name: string) => Promise<ProjectChoice>
  /** Gdy podane: pod datą wystawienia pole terminu płatności (zakupy) */
  onDueDateChange?: (invoice: KsefImportedInvoice, dueDate: string | null) => void
  /** Wiersze nagłówków grup według kontrahenta (widok „do zapłaty”) */
  groupBySeller?: boolean
  /** Ukryte kolumny (wybór „Kolumny” nad listą) */
  hiddenColumns?: Set<InvoiceColumnKey>
  /** Imiona osób, które dodały faktury (kolumna „Dodano przez”) */
  submitterNames?: Record<string, string>
}

export type InvoiceColumnKey = 'netvat' | 'category' | 'costType' | 'supplierDesc' | 'source' | 'addedBy'
export const INVOICE_COLUMN_LABELS: Record<InvoiceColumnKey, string> = {
  netvat: 'Netto i VAT',
  category: 'Kategoria / projekt',
  costType: 'Rodzaj kosztu',
  supplierDesc: 'Opis dostawcy',
  source: 'Źródło',
  addedBy: 'Dodano przez',
}
/** Kolumny tylko na liście zakupów (w menu „Kolumny” sprzedaży ich nie ma). */
export const PURCHASE_ONLY_COLUMNS: InvoiceColumnKey[] = ['category', 'costType', 'supplierDesc', 'source', 'addedBy']
/** Kolumny domyślnie ukryte (dopóki ktoś ich nie włączy). */
export const DEFAULT_HIDDEN_COLUMNS: InvoiceColumnKey[] = ['costType', 'supplierDesc', 'source', 'addedBy']

/** „Rodzaj kosztu”: sposób rozłożenia kosztu z faktury, a bez ustawienia – z kategorii. */
function costTypeText(inv: KsefImportedInvoice, categories?: CategoryRow[]) {
  const x = inv as { cost_spread?: string | null; spread_months?: number | null }
  if (inv.cost_split && !isSpreadMode(x.cost_spread)) return 'wg pozycji'
  const cat = categories?.find(c => c.id === inv.category_id)
  const r = resolveSpread(
    { mode: x.cost_spread, months: x.spread_months },
    cat ? { mode: cat.cost_spread, months: cat.spread_months, name: cat.name } : null,
  )
  return spreadText(r.mode, r.months)
}

/** Źródło faktury zakupowej: KSeF, zdjęcie (WhatsApp / aplikacja) albo e-mail. */
export function invoiceSourceLabel(inv: { origin?: string | null; submitted_by?: string | null }, emailDoc?: boolean) {
  if (inv.origin === 'misk') return MD_T.sourceLabel
  if (inv.origin !== 'photo') return 'KSeF'
  return emailDoc ? 'e-mail' : 'zdjęcie'
}

export function InvoiceTable({
  invoices,
  selectedIds,
  onSelectionChange,
  onRowClick,
  rowHref,
  onDelete,
  isLoading = false,
  fixedSubjectType,
  onTogglePaid,
  onSetPaid,
  onPartialPaid,
  onOffset,
  onPayRequest,
  onRefundChange,
  refundPeople,
  onNotMine,
  onRefundToChange,
  onPrivate,
  onPrivateWho,
  categories,
  onCategoryChange,
  scopes,
  onScopeChange,
  stores,
  onStoreChange,
  projects,
  onProjectChange,
  onProjectCreate,
  onSplit,
  onCreateProject,
  onDueDateChange,
  groupBySeller = false,
  commentCounts,
  hiddenColumns,
  submitterNames,
}: InvoiceTableProps) {
  const today = useMemo(localToday, [])
  const showDue = fixedSubjectType === 'Subject2'
  // Grupy według kontrahenta w kolejności z API (alfabetycznie), w grupie od najbliższego terminu
  const groups = useMemo(() => {
    if (!groupBySeller) return null
    const map = new Map<
      string,
      {
        key: string
        name: string
        nip: string | null
        items: KsefImportedInvoice[]
        total: number
        earliest: string | null
      }
    >()
    for (const inv of invoices) {
      const key = sellerKey(inv)
      let g = map.get(key)
      if (!g) {
        g = {
          key,
          name: inv.seller_name?.trim() || inv.seller_nip || 'Nieznany kontrahent',
          nip: inv.seller_nip ?? null,
          items: [],
          total: 0,
          earliest: null,
        }
        map.set(key, g)
      }
      g.items.push(inv)
      // Suma grupy w złotych: faktury w USD / EUR po kursie NBP z faktury
      const left = remaining(inv)
      const leftPln = isForeignCurrency(inv) ? (toPln(left, inv) ?? 0) : left
      g.total = Math.round((g.total + leftPln) * 100) / 100
      if (inv.due_date && (!g.earliest || inv.due_date < g.earliest)) g.earliest = inv.due_date
    }
    const list = [...map.values()]
    for (const g of list) g.items.sort((a, b) => (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999'))
    return list.sort((a, b) => a.name.localeCompare(b.name, 'pl'))
  }, [groupBySeller, invoices])
  const showCategory = !!categories && !!onCategoryChange && !hiddenColumns?.has('category')
  const showNetVat = !hiddenColumns?.has('netvat')
  const showSource = !!hiddenColumns && !hiddenColumns.has('source')
  const showAddedBy = !!submitterNames && !hiddenColumns?.has('addedBy')
  const showCostType = fixedSubjectType === 'Subject2' && !!hiddenColumns && !hiddenColumns.has('costType')
  const showSupplierDesc = fixedSubjectType === 'Subject2' && !!hiddenColumns && !hiddenColumns.has('supplierDesc')
  const showProject = !!projects && !!onProjectChange && !!onProjectCreate
  const showSeller = fixedSubjectType !== 'Subject1'
  const showBuyer = fixedSubjectType !== 'Subject2'
  const showType = !fixedSubjectType
  const cols =
    8 -
    (showNetVat ? 0 : 2) +
    (showSource ? 1 : 0) +
    (showAddedBy ? 1 : 0) +
    (showCostType ? 1 : 0) +
    (showSupplierDesc ? 1 : 0) +
    (showCategory ? 1 : 0) +
    (showSeller ? 1 : 0) +
    (showBuyer ? 1 : 0) +
    (showType ? 1 : 0)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const canSplit = showProject && !!onSplit && !!onCreateProject
  // „Zapłać”: faktury zakupu (dane do przelewu; później zlecenie przelewu z banku)
  const canPay = fixedSubjectType === 'Subject2' && !!onTogglePaid
  const [payInvoice, setPayInvoice] = useState<KsefImportedInvoice | null>(null)
  // Faktury „KILKA”: lista pozycji domyślnie zwinięta; rozwinięte zapamiętane w przeglądarce
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  useEffect(() => {
    try {
      const raw = localStorage.getItem(EXPANDED_KEY)
      if (raw) setExpanded(new Set(JSON.parse(raw) as string[]))
    } catch {}
  }, [])
  const setLinesOpen = (id: string, value: boolean) =>
    setExpanded(prev => {
      if (prev.has(id) === value) return prev
      const next = new Set(prev)
      if (value) next.add(id)
      else next.delete(id)
      try {
        localStorage.setItem(EXPANDED_KEY, JSON.stringify([...next].slice(-200)))
      } catch {}
      return next
    })
  const toggleLines = (id: string) => setLinesOpen(id, !expanded.has(id))

  const handleSelectAll = (checked: boolean) => {
    if (checked) {
      const allIds = new Set(invoices.map(inv => inv.id))
      onSelectionChange(allIds)
    } else {
      onSelectionChange(new Set())
    }
  }

  const handleSelectOne = (id: string, checked: boolean) => {
    const newSelectedIds = new Set(selectedIds)
    if (checked) {
      newSelectedIds.add(id)
    } else {
      newSelectedIds.delete(id)
    }
    onSelectionChange(newSelectedIds)
  }

  const handleDelete = async (id: string) => {
    setDeletingId(id)
    try {
      await onDelete(id)
    } finally {
      setDeletingId(null)
    }
  }

  const formatCurrency = (amount: number) => {
    return Number(amount ?? 0).toLocaleString(APP_LOCALE, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  }

  const formatDate = (date: string | undefined) => {
    if (!date) return '-'
    return new Date(date).toLocaleDateString(APP_LOCALE)
  }

  const getSubjectTypeBadge = (subjectType: string) => {
    if (subjectType === 'Subject1') {
      return (
        <Badge variant="outline" className="bg-green-50">
          Sprzedaż
        </Badge>
      )
    }
    if (subjectType === 'Subject3' || subjectType === 'SubjectAuthorized') {
      return (
        <Badge variant="outline" className="bg-violet-50">
          {subjectType === 'Subject3' ? 'Podmiot inny' : 'Podmiot upoważniony'}
        </Badge>
      )
    }
    return (
      <Badge variant="outline" className="bg-blue-50">
        Zakupy
      </Badge>
    )
  }

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'imported':
        return <Badge variant="outline">Zaimportowana</Badge>
      case 'processed':
        return <Badge variant="secondary">Przetworzona</Badge>
      case 'exported':
        return <Badge>Wyeksportowana</Badge>
      default:
        return <Badge variant="outline">{status}</Badge>
    }
  }

  const renderRow = (invoice: KsefImportedInvoice) => {
    const split = canSplit && !!invoice.cost_split
    const open = split && expanded.has(invoice.id)
    const href = rowHref?.(invoice)
    return (
      <Fragment key={invoice.id}>
        <TableRow
          className={`cursor-pointer transition-colors ${
            invoice.refund_status === 'to_refund'
              ? 'bg-rose-500/10 hover:bg-rose-500/15'
              : onTogglePaid && invoice.payment_status === 'paid'
                ? PAID_ROW
                : ''
          }`}
          data-row-id={invoice.id}
          {...rowLinkHandlers(href, () => onRowClick(invoice))}
          title={invoice.refund_status === 'to_refund' ? REFUND_NOTE : undefined}
        >
          <TableCell onClick={e => e.stopPropagation()}>
            <Checkbox
              checked={selectedIds.has(invoice.id)}
              onCheckedChange={checked => handleSelectOne(invoice.id, checked as boolean)}
            />
          </TableCell>
          <TableCell className="max-w-[9.5rem] font-medium @min-[76rem]:max-w-[11rem]">
            <div className="truncate">
              <RowLink href={href} title={invoice.invoice_number ?? undefined}>
                {invoice.invoice_number}
              </RowLink>
            </div>
            {(invoice.approval_status || commentCounts?.[invoice.id]) && (
              <div className="mt-0.5 flex flex-wrap items-center gap-1">
                <ApprovalBadge status={invoice.approval_status} step={invoice.approval_step} />
                <CommentCount counts={commentCounts?.[invoice.id]} />
              </div>
            )}
            {invoice.origin === 'photo' && (invoice as { email_source?: boolean }).email_source ? (
              <Badge
                className={`mt-0.5 gap-1 whitespace-nowrap px-1.5 py-0 text-[10px] font-normal ${invoice.description_status === 'to_describe' ? 'bg-red-600 text-white hover:bg-red-600' : ''}`}
                variant={invoice.description_status === 'to_describe' ? 'default' : 'outline'}
                title="Przyszła mailem na adres firmy (poza KSeF) – pozycje i opis odczytało AI"
              >
                <Mail className="h-3 w-3" />{' '}
                {invoice.description_status === 'to_describe' ? 'z maila – do obróbki' : 'z maila'}
              </Badge>
            ) : (
              invoice.origin === 'photo' && (
                <Badge
                  variant="outline"
                  className="mt-0.5 gap-1 whitespace-nowrap px-1.5 py-0 text-[10px] font-normal"
                  title="Dodana zdjęciem (poza KSeF) – pozycje i opis odczytało AI"
                >
                  <Camera className="h-3 w-3" /> ze zdjęcia
                </Badge>
              )
            )}
            {invoice.description_status === 'to_describe' && !(invoice as { email_source?: boolean }).email_source && (
              <Badge
                className="mt-0.5 ml-1 whitespace-nowrap bg-sky-600 px-1.5 py-0 text-[10px] font-normal text-white hover:bg-sky-600"
                title="Od pracownika – czeka na opis fakturzystki"
              >
                do opisu
              </Badge>
            )}
          </TableCell>
          <TableCell className="whitespace-nowrap">
            <div>{formatDate(invoice.issue_date)}</div>
            {showDue &&
              (onDueDateChange ? (
                <label
                  className={`mt-0.5 flex items-center gap-1 text-xs ${dueTone(invoice.due_date, today, invoice.payment_status === 'paid')}`}
                  onClick={e => e.stopPropagation()}
                  title={
                    invoice.due_date && invoice.payment_status !== 'paid'
                      ? dueWhen(invoice.due_date, today)
                      : 'Termin płatności'
                  }
                >
                  termin
                  <input
                    type="date"
                    value={invoice.due_date ?? ''}
                    onChange={e => onDueDateChange(invoice, e.target.value || null)}
                    className="w-[7.4rem] rounded border border-transparent bg-transparent px-0.5 text-xs hover:border-border focus:border-border focus:outline-none"
                  />
                </label>
              ) : invoice.due_date ? (
                <div className={`text-xs ${dueTone(invoice.due_date, today, invoice.payment_status === 'paid')}`}>
                  termin {plDate(invoice.due_date)}
                </div>
              ) : null)}
          </TableCell>
          {showSeller && (
            <TableCell
              className={`text-sm ${fixedSubjectType ? 'max-w-[12rem] @min-[76rem]:max-w-[15rem]' : 'max-w-[340px]'}`}
            >
              {!!stores?.length && !!onStoreChange && (
                <div className="mb-1" onClick={e => e.stopPropagation()}>
                  <DictSelect
                    items={stores}
                    value={invoice.store_id}
                    noneLabel="Bez sklepu"
                    className="h-8 w-[10rem] max-w-full text-xs"
                    onChange={v => onStoreChange(invoice, v)}
                  />
                </div>
              )}
              <div className="truncate">
                <RowLink href={href} title={invoice.seller_name ?? undefined}>
                  {invoice.seller_name}
                </RowLink>
              </div>
              <div className="text-muted-foreground">{invoice.seller_nip}</div>
              {(invoice.not_mine_at || invoice.own_check === 'ask') && (
                <RowLink href={href} className="block text-[11px] font-medium text-rose-700 dark:text-rose-400">
                  {!invoice.not_mine_at
                    ? 'Czy to zakup firmy?'
                    : invoice.not_mine_confirmed_at
                      ? 'To nie nasza faktura – potwierdzone'
                      : 'Zgłoszona: to nie nasza faktura'}
                </RowLink>
              )}
              {invoice.person_warning && (
                <Badge
                  className="mt-0.5 gap-1 whitespace-nowrap bg-red-600 px-1.5 py-0 text-[10px] font-normal text-white hover:bg-red-600"
                  title={PO.invoiceBadgeTitle(invoice.person_warning.person)}
                >
                  <AlertTriangle className="h-3 w-3" /> {PO.invoiceBadge}
                </Badge>
              )}
            </TableCell>
          )}
          {showBuyer && (
            <TableCell className="text-sm">
              <div>
                <RowLink href={href}>{invoice.buyer_name}</RowLink>
              </div>
              <div className="text-muted-foreground">{invoice.buyer_identifier_value}</div>
            </TableCell>
          )}
          {showSupplierDesc && (
            <TableCell className="max-w-[16rem] text-sm text-muted-foreground">
              {invoice.supplier_desc ? (
                <div className="line-clamp-2 whitespace-normal leading-snug" title={invoice.supplier_desc}>
                  {invoice.supplier_desc}
                </div>
              ) : (
                '—'
              )}
            </TableCell>
          )}
          {showSource && (
            <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
              {invoiceSourceLabel(invoice, (invoice as { email_source?: boolean }).email_source)}
            </TableCell>
          )}
          {showAddedBy && (
            <TableCell className="max-w-[9rem] truncate text-sm text-muted-foreground">
              {invoice.submitted_by
                ? (submitterNames?.[invoice.submitted_by] ?? 'Osoba z zespołu')
                : invoice.origin === 'photo'
                  ? '—'
                  : invoice.origin === 'misk'
                    ? MD_T.sourceLong
                    : 'pobrana z KSeF'}
            </TableCell>
          )}
          {showNetVat && (
            <TableCell
              className={`whitespace-nowrap text-right ${fixedSubjectType ? 'hidden @min-[76rem]:table-cell' : ''}`}
            >
              {formatCurrency(invoice.net_amount)} {currencyLabel(invoice.currency)}
            </TableCell>
          )}
          {showNetVat && (
            <TableCell
              className={`whitespace-nowrap text-right ${fixedSubjectType ? 'hidden @min-[76rem]:table-cell' : ''}`}
            >
              {formatCurrency(invoice.vat_amount)} {currencyLabel(invoice.currency)}
            </TableCell>
          )}
          <TableCell className="whitespace-nowrap text-right">
            <div className="font-bold">
              <RowLink href={href}>
                {formatCurrency(invoice.gross_amount)} {currencyLabel(invoice.currency)}
              </RowLink>
            </div>
            {isForeignCurrency(invoice) && (
              <div
                className="whitespace-normal text-[11px] leading-tight text-muted-foreground"
                title="Faktura w obcej walucie – w księgach i VAT liczona w złotych po kursie NBP z dnia roboczego przed datą faktury"
              >
                {plnNote(invoice)}
              </div>
            )}
            {fixedSubjectType && (
              <div className="text-xs text-muted-foreground @min-[76rem]:hidden">
                netto {formatCurrency(invoice.net_amount)} {currencyLabel(invoice.currency)}
              </div>
            )}
          </TableCell>
          {showCostType && (
            <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
              {costTypeText(invoice, categories)}
            </TableCell>
          )}
          {showCategory && (
            <TableCell onClick={e => e.stopPropagation()} className="w-[10.5rem] space-y-1.5">
              {split ? (
                <button
                  type="button"
                  onClick={() => toggleLines(invoice.id)}
                  className="flex h-8 w-[10rem] items-center gap-1 rounded-md border border-dashed px-2 text-left text-xs text-muted-foreground hover:bg-muted"
                  title={open ? 'Zwiń listę pozycji' : 'Rozwiń listę pozycji z projektami i kategoriami'}
                  aria-expanded={open}
                >
                  {open ? (
                    <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 shrink-0" />
                  )}
                  {open ? 'Zwiń pozycje' : 'Pokaż pozycje'}
                </button>
              ) : (
                <div className="relative">
                  <DictSelect
                    items={categories!}
                    value={invoice.category_id}
                    noneLabel="Bez kategorii"
                    searchPlaceholder="Szukaj kategorii…"
                    onChange={v => onCategoryChange!(invoice, v)}
                  />
                  {invoice.category_ai && invoice.category_id && (
                    <span
                      className="absolute -right-1.5 -top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-violet-100 text-violet-600 ring-1 ring-background dark:bg-violet-950 dark:text-violet-300"
                      title="Kategorię przypisało AI. Zmień ją, jeśli się nie zgadzasz – AI weźmie to pod uwagę przy kolejnych fakturach."
                    >
                      <Sparkles className="h-2.5 w-2.5" />
                    </span>
                  )}
                </div>
              )}
              {!split && !!scopes?.length && !!onScopeChange && (
                <DictSelect
                  items={scopes}
                  value={invoice.scope_id}
                  noneLabel="Bez zakresu"
                  onChange={v => onScopeChange(invoice, v)}
                />
              )}
              {showProject && (
                <div className="w-[10rem]">
                  <ProjectSelect
                    compact
                    projects={projects!}
                    value={invoice.project_id ?? null}
                    emptyLabel="Koszt ogólny"
                    onChange={pid => onProjectChange!(invoice, pid)}
                    onCreate={name => onProjectCreate!(invoice, name)}
                    split={split}
                    onSplit={
                      canSplit
                        ? () => {
                            setLinesOpen(invoice.id, true)
                            return onSplit!(invoice)
                          }
                        : undefined
                    }
                  />
                </div>
              )}
            </TableCell>
          )}
          {showType && <TableCell>{getSubjectTypeBadge(invoice.subject_type)}</TableCell>}
          {onTogglePaid ? (
            <TableCell onClick={e => e.stopPropagation()}>
              <PaidStatusMenu
                status={invoice.payment_status}
                onSetPaid={paid =>
                  onSetPaid
                    ? onSetPaid(invoice, paid)
                    : paid !== (invoice.payment_status === 'paid') && onTogglePaid(invoice)
                }
                onPartial={onPartialPaid ? () => onPartialPaid(invoice) : undefined}
                onOffset={onOffset ? () => onOffset(invoice) : undefined}
                offsetAmount={invoice.offset_amount}
                paidAmount={invoice.paid_amount}
                onPrivate={onPrivate && !invoice.private_status ? () => onPrivate(invoice, 'mark') : undefined}
              />
              {invoice.person_warning && invoice.payment_status !== 'paid' && (
                <div
                  className="mt-1 max-w-[11rem] whitespace-normal text-[11px] font-medium leading-tight text-red-700 dark:text-red-400"
                  title={PO.invoiceBadgeTitle(invoice.person_warning.person)}
                >
                  {PO.payWarnShort}
                </div>
              )}
              {!!invoice.offset_amount && Number(invoice.offset_amount) > 0.005 && (
                <div
                  className="mt-0.5 max-w-[11rem] whitespace-normal text-[11px] leading-tight text-violet-700 dark:text-violet-400"
                  title={invoice.offset_doc ? PAID_TEXTS.offsetDocShort(invoice.offset_doc) : undefined}
                >
                  {settledByOffset(invoice.payment_status, invoice.offset_amount, invoice.paid_amount)
                    ? invoice.offset_doc
                      ? PAID_TEXTS.offsetDocShort(invoice.offset_doc)
                      : null
                    : PAID_TEXTS.offsetPart(
                        `${formatCurrency(Number(invoice.offset_amount))} ${invoice.currency || PAID_TEXTS.currency}`,
                      )}
                </div>
              )}
              {invoice.person_warning && invoice.payment_status !== 'paid' && (
                <div
                  className="mt-1 max-w-[11rem] whitespace-normal text-[11px] font-medium leading-tight text-red-700 dark:text-red-400"
                  title={PO.invoiceBadgeTitle(invoice.person_warning.person)}
                >
                  {PO.payWarnShort}
                </div>
              )}
              {invoice.pay_requested_at && invoice.payment_status !== 'paid' && (
                <div
                  className="mt-1 max-w-[11rem] whitespace-normal text-[11px] font-medium leading-tight text-amber-700 dark:text-amber-400"
                  title={
                    invoice.pay_request_note
                      ? `Uwaga: ${invoice.pay_request_note}`
                      : 'Zlecona do zapłaty – czeka na przelew'
                  }
                >
                  zlecona do zapłaty{invoice.pay_requested_by_name ? ` · ${invoice.pay_requested_by_name}` : ''}
                </div>
              )}
              {invoice.payment_status === 'partial' && invoice.paid_amount != null && (
                <div
                  className="mt-0.5 whitespace-nowrap text-[11px] text-muted-foreground"
                  title="Zapłacono / kwota faktury"
                >
                  {formatCurrency(Number(invoice.paid_amount))} z {formatCurrency(Number(invoice.gross_amount))}{' '}
                  {currencyLabel(invoice.currency)}
                </div>
              )}
              {invoice.payment_status === 'paid' &&
                invoice.payment_method &&
                invoice.payment_method in SPOT_METHOD_LABEL && (
                  <div className="mt-0.5 text-[11px] text-muted-foreground">
                    {SPOT_METHOD_LABEL[invoice.payment_method as SpotMethod]}
                  </div>
                )}
              {invoice.refund_status === 'to_refund' && (
                <div
                  className="mt-1 max-w-[11rem] whitespace-normal text-[11px] leading-tight text-rose-700 dark:text-rose-400"
                  title={REFUND_NOTE}
                >
                  Brak na wyciągu – prawdopodobnie prywatne środki, do zwrotu płacącemu
                  {onRefundChange && (
                    <button
                      type="button"
                      className="ml-1 underline hover:no-underline"
                      onClick={() => onRefundChange(invoice, 'refunded')}
                    >
                      Zwrócono
                    </button>
                  )}
                </div>
              )}
              {invoice.refund_status === 'no_statement' && (
                <div
                  className="mt-0.5 max-w-[11rem] whitespace-normal text-[11px] leading-tight text-muted-foreground"
                  title={NO_STATEMENT_NOTE}
                >
                  brak wyciągu za ten dzień
                </div>
              )}
              {invoice.refund_status === 'refunded' && (
                <div className="mt-0.5 text-[11px] text-muted-foreground">
                  zwrócono{invoice.refunded_at ? ` ${plDate(invoice.refunded_at)}` : ' płacącemu'}
                  {onRefundChange && (
                    <button
                      type="button"
                      className="ml-1 font-medium text-rose-700 underline hover:no-underline dark:text-rose-400"
                      title="Cofnij „Zwrócono” – dokument wróci do zwrotu"
                      onClick={() => onRefundChange(invoice, 'to_refund')}
                    >
                      Cofnij zwrot
                    </button>
                  )}
                </div>
              )}
              {invoice.refund_status && refundPeople && onRefundToChange && (
                <div className="mt-1">
                  <RefundPersonSelect
                    people={refundPeople}
                    value={invoice.refund_to}
                    submittedBy={invoice.submitted_by}
                    onChange={k => onRefundToChange(invoice, k)}
                  />
                </div>
              )}
              {invoice.private_status && (
                <PrivatePurchaseNote
                  status={invoice.private_status}
                  settledAt={invoice.private_settled_at}
                  by={invoice.private_by}
                  people={refundPeople}
                  onWho={onPrivateWho ? k => onPrivateWho(invoice, k) : undefined}
                  onSettled={onPrivate ? settled => onPrivate(invoice, settled ? 'settled' : 'owed') : undefined}
                />
              )}
            </TableCell>
          ) : (
            <TableCell>{getStatusBadge(invoice.status)}</TableCell>
          )}
          <TableCell onClick={e => e.stopPropagation()}>
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 data-[state=open]:bg-accent"
                  aria-label="Akcje faktury"
                  title="Akcje faktury"
                >
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel className="truncate text-xs font-normal text-muted-foreground">
                  {invoice.invoice_number}
                </DropdownMenuLabel>
                <DropdownMenuItem onSelect={() => onRowClick(invoice)}>
                  <Eye className="mr-2 h-4 w-4" />
                  Podgląd
                </DropdownMenuItem>
                {canPay && invoice.payment_status !== 'paid' && (
                  <DropdownMenuItem onSelect={() => setPayInvoice(invoice)}>
                    <Landmark className="mr-2 h-4 w-4" />
                    Zapłać
                  </DropdownMenuItem>
                )}
                {(invoice.payment_status === 'paid' || invoice.payment_status === 'partial') && (
                  <DropdownMenuItem asChild>
                    <Link href={`/invoices/bank/potwierdzenie?ksef=${invoice.id}`}>
                      <FileCheck className="mr-2 h-4 w-4" />
                      Підтвердження оплати
                    </Link>
                  </DropdownMenuItem>
                )}
                {onTogglePaid && (
                  <DropdownMenuItem onSelect={() => onTogglePaid(invoice)}>
                    {invoice.payment_status === 'paid' ? (
                      <CircleDashed className="mr-2 h-4 w-4" />
                    ) : (
                      <CheckCircle2 className="mr-2 h-4 w-4" />
                    )}
                    {invoice.payment_status === 'paid' ? 'Oznacz jako niezapłaconą' : 'Oznacz jako zapłaconą'}
                  </DropdownMenuItem>
                )}
                {onPayRequest && invoice.payment_status !== 'paid' && (
                  <DropdownMenuItem onSelect={() => onPayRequest(invoice, !invoice.pay_requested_at)}>
                    {invoice.pay_requested_at ? <Undo2 className="mr-2 h-4 w-4" /> : <Send className="mr-2 h-4 w-4" />}
                    {invoice.pay_requested_at ? 'Cofnij zlecenie zapłaty' : 'Zleć do zapłaty'}
                  </DropdownMenuItem>
                )}
                {onPartialPaid && invoice.payment_status !== 'paid' && (
                  <DropdownMenuItem onSelect={() => onPartialPaid(invoice)}>
                    <Coins className="mr-2 h-4 w-4" />
                    Zapłacono częściowo…
                  </DropdownMenuItem>
                )}
                {onOffset && invoice.payment_status !== 'paid' && (
                  <DropdownMenuItem onSelect={() => onOffset(invoice)}>
                    <ArrowLeftRight className="mr-2 h-4 w-4" />
                    {PAID_TEXTS.offsetMenu}
                  </DropdownMenuItem>
                )}
                {onNotMine && canReportNotMine(invoice) && !invoice.not_mine_at && (
                  <DropdownMenuItem onSelect={() => onNotMine(invoice)}>
                    <FileX2 className="mr-2 h-4 w-4" />
                    To nie moja faktura
                  </DropdownMenuItem>
                )}
                {onPrivate && (
                  <DropdownMenuItem onSelect={() => onPrivate(invoice, invoice.private_status ? 'unmark' : 'mark')}>
                    <UserRound className="mr-2 h-4 w-4" />
                    {invoice.private_status ? PT.menuUnmark : PT.menuMark}
                  </DropdownMenuItem>
                )}
                {onPrivate && invoice.private_status && (
                  <DropdownMenuItem
                    onSelect={() => onPrivate(invoice, invoice.private_status === 'owed' ? 'settled' : 'owed')}
                  >
                    <HandCoins className="mr-2 h-4 w-4" />
                    {invoice.private_status === 'owed' ? PT.menuSettled : PT.menuOwed}
                  </DropdownMenuItem>
                )}
                {onRefundChange &&
                  onRefundToChange &&
                  invoice.payment_status === 'paid' &&
                  !invoice.refund_status &&
                  !invoice.private_status && (
                    <DropdownMenuItem onSelect={() => onRefundChange(invoice, 'to_refund')}>
                      <HandCoins className="mr-2 h-4 w-4" />
                      Zapłacił pracownik – do zwrotu
                    </DropdownMenuItem>
                  )}
                {onRefundChange &&
                  onRefundToChange &&
                  (invoice.refund_status === 'to_refund' || invoice.refund_status === 'no_statement') && (
                    <DropdownMenuItem onSelect={() => onRefundChange(invoice, null)}>
                      <Landmark className="mr-2 h-4 w-4" />
                      Nie do zwrotu (zapłacono z firmy)
                    </DropdownMenuItem>
                  )}
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild>
                  <a href={`/api/ksef/inbox/${invoice.id}/xml?download=1`}>
                    <Download className="mr-2 h-4 w-4" />
                    Pobierz XML
                  </a>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  variant="destructive"
                  onSelect={() => {
                    if (
                      window.confirm(
                        `Usunąć fakturę ${invoice.invoice_number} z listy? W KSeF zostaje bez zmian, można ją pobrać ponownie.`,
                      )
                    )
                      void handleDelete(invoice.id)
                  }}
                  disabled={deletingId === invoice.id}
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  {deletingId === invoice.id ? 'Usuwanie...' : 'Usuń z listy'}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </TableCell>
        </TableRow>
        {open && (
          <TableRow className="bg-muted/20 hover:bg-muted/20">
            <TableCell colSpan={cols} className="pt-0 whitespace-normal">
              <InvoiceLinesSplit
                invoiceId={invoice.id}
                categories={categories ?? []}
                scopes={scopes ?? []}
                projects={projects ?? []}
                onCreateProject={onCreateProject!}
              />
            </TableCell>
          </TableRow>
        )}
      </Fragment>
    )
  }

  return (
    <div className="@container rounded-lg border border-border overflow-clip">
      <StickyXScroll>
        <Table
          containerClassName="overflow-visible"
          className={
            fixedSubjectType ? '[&_td]:px-2 [&_th]:px-2 @min-[76rem]:[&_td]:px-3 @min-[76rem]:[&_th]:px-3' : undefined
          }
        >
          <TableHeader>
            <TableRow className="bg-muted/50">
              <TableHead className="w-12">
                <Checkbox
                  checked={selectedIds.size === invoices.length && invoices.length > 0}
                  onCheckedChange={handleSelectAll}
                />
              </TableHead>
              <TableHead>Nr faktury</TableHead>
              <TableHead>Data</TableHead>
              {showSeller && <TableHead>{fixedSubjectType ? 'Sprzedawca' : 'Sprzedawca / NIP'}</TableHead>}
              {showBuyer && <TableHead>{fixedSubjectType ? 'Nabywca' : 'Nabywca / NIP'}</TableHead>}
              {showSupplierDesc && <TableHead>Opis dostawcy</TableHead>}
              {showSource && <TableHead>Źródło</TableHead>}
              {showAddedBy && <TableHead>Dodano przez</TableHead>}
              {showNetVat && (
                <TableHead className={`text-right ${fixedSubjectType ? 'hidden @min-[76rem]:table-cell' : ''}`}>
                  {fixedSubjectType ? 'Netto' : 'Kwota netto'}
                </TableHead>
              )}
              {showNetVat && (
                <TableHead className={`text-right ${fixedSubjectType ? 'hidden @min-[76rem]:table-cell' : ''}`}>
                  VAT
                </TableHead>
              )}
              <TableHead className="text-right font-bold">
                {fixedSubjectType ? (
                  <>
                    <span className="@min-[76rem]:hidden">Brutto / netto</span>
                    <span className="hidden @min-[76rem]:inline">Brutto</span>
                  </>
                ) : (
                  'Brutto'
                )}
              </TableHead>
              {showCostType && <TableHead>Rodzaj kosztu</TableHead>}
              {showCategory && <TableHead>{showProject ? 'Kategoria / projekt' : 'Kategoria'}</TableHead>}
              {showType && <TableHead>Typ</TableHead>}
              <TableHead>{onTogglePaid ? 'Płatność' : 'Status'}</TableHead>
              <TableHead className="w-10"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody
            className={isLoading && invoices.length > 0 ? 'opacity-60 transition-opacity' : undefined}
            aria-busy={isLoading || undefined}
          >
            {isLoading && invoices.length === 0 ? (
              <TableRow>
                <TableCell colSpan={cols} className="text-center py-8 text-muted-foreground">
                  Ładowanie...
                </TableCell>
              </TableRow>
            ) : invoices.length === 0 ? (
              <TableRow>
                <TableCell colSpan={cols} className="text-center py-8 text-muted-foreground">
                  Brak faktur do wyświetlenia
                </TableCell>
              </TableRow>
            ) : groups ? (
              groups.map(g => (
                <Fragment key={g.key}>
                  <TableRow className="bg-muted/40 hover:bg-muted/40">
                    <TableCell colSpan={cols} className="py-2">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                        <div className="min-w-0">
                          <span className="font-semibold">{g.name}</span>
                          {g.nip && <span className="ml-2 text-xs text-muted-foreground">NIP {g.nip}</span>}
                        </div>
                        <div className="flex flex-wrap items-baseline gap-x-3 text-sm">
                          <span className="text-muted-foreground">
                            {g.items.length} {g.items.length === 1 ? 'faktura' : 'faktur(y)'}
                          </span>
                          {g.earliest && (
                            <span className={dueTone(g.earliest, today, false)}>
                              najbliższy termin {plDate(g.earliest)} ({dueWhen(g.earliest, today)})
                            </span>
                          )}
                          <span className="font-bold">{formatCurrency(g.total)} zł</span>
                        </div>
                      </div>
                    </TableCell>
                  </TableRow>
                  {g.items.map(invoice => renderRow(invoice))}
                </Fragment>
              ))
            ) : (
              invoices.map(invoice => renderRow(invoice))
            )}
          </TableBody>
        </Table>
      </StickyXScroll>
      {payInvoice && (
        <PurchasePayDialog
          invoice={payInvoice}
          open
          onOpenChange={o => !o && setPayInvoice(null)}
          onMarkPaid={onTogglePaid ? () => onTogglePaid(payInvoice) : undefined}
        />
      )}
    </div>
  )
}
