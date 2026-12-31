'use client'

import { APP_LOCALE, HOME_CURRENCY } from '@/lib/country'
import { useRef, useState } from 'react'
import { FileUp, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { showPayrollImport } from './payroll-toast'
import { addDocumentFromChat } from '@/components/si-msk/miska-chat-file'

const pln = (v: number) => (Number(v) || 0).toLocaleString('uk-UA', { style: 'currency', currency: 'UAH' })
const LABEL: Record<string, string> = { PIT4: 'PIT-4', ZUS_SPOLKA: 'ZUS wspólnicy' }

/**
 * Wgranie „Informacji o zobowiązaniach podatkowych” od księgowej (PDF). Program rozpoznaje firmę,
 * okres i kwoty, zamyka miesiąc i pokazuje klientowi kwotę do zapłaty.
 * Lista płac, lista rachunków albo rachunek do umowy trafia do Kadry → Płace (zamiast błędu),
 * a inny dokument (np. faktura) – do „Moje dokumenty”.
 */
export function TaxInfoUpload({
  companyId,
  onDone,
  variant = 'outline',
  label = 'Wgraj informację podatkową (PDF)',
  size,
  className,
}: {
  companyId: string
  onDone?: () => void
  variant?: 'outline' | 'default' | 'secondary'
  label?: string
  size?: 'default' | 'sm'
  className?: string
}) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)

  const send = async (file: File, force = false): Promise<void> => {
    const fd = new FormData()
    fd.append('file', file)
    fd.append('company_id', companyId)
    if (force) fd.append('force', '1')
    const res = await fetch('/api/tax-obligations/import', { method: 'POST', body: fd })
    const json = await res.json().catch(() => ({}))
    if (res.status === 409 && json.mismatch) {
      toast.error(json.error, {
        duration: 15000,
        action: { label: 'Zapisz mimo to', onClick: () => void run(file, true) },
      })
      return
    }
    if (res.status === 422 && json.other_document) {
      // To nie informacja podatkowa (np. faktura) – zapisujemy plik w „Moje dokumenty”, rodzaj rozpozna AI
      const t = toast.loading('Це не податкова інформація – додаю файл до «Мої документи»…')
      try {
        const reply = await addDocumentFromChat(companyId, file, '')
        toast.success(reply.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1'), { id: t, duration: 12000 })
        onDone?.()
      } catch (e) {
        toast.error((e as Error).message, { id: t })
      }
      return
    }
    if (!res.ok) throw new Error(json.error || `Błąd ${res.status}`)
    if (showPayrollImport(json)) {
      onDone?.()
      return
    }
    const items = (json.items ?? []) as { period: string; tax_type: string; amount: number }[]
    const total = items.reduce((s, i) => s + i.amount, 0)
    const list = items
      .map(i => `${LABEL[i.tax_type] ?? i.tax_type} ${i.period.slice(5)}/${i.period.slice(0, 4)}: ${pln(i.amount)}`)
      .join(', ')
    toast.success(
      `Odczytano: ${list}. Do zapłaty ${pln(total)}.${json.matched ? ` Przypisano przelewy z wyciągu: ${json.matched}.` : ''}`,
      { duration: 10000 },
    )
    onDone?.()
  }

  const run = async (file: File, force = false) => {
    setBusy(true)
    try {
      await send(file, force)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <input
        ref={input}
        type="file"
        accept="application/pdf,.pdf"
        multiple
        className="hidden"
        onChange={async e => {
          const files = Array.from(e.target.files ?? [])
          e.target.value = ''
          for (const f of files) await run(f)
        }}
      />
      <Button
        variant={variant}
        size={size}
        className={className}
        onClick={() => input.current?.click()}
        disabled={busy}
      >
        {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileUp className="mr-2 h-4 w-4" />}
        <span className="min-w-0">{busy ? 'Czytam dokument…' : label}</span>
      </Button>
    </>
  )
}
