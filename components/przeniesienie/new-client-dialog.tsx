'use client'

import { COMPANY_REGISTRY_LOOKUP, TAX_ID_T, hasTaxIdLength, isValidUaCompanyCode } from '@/lib/country/ua/ids'
import { useRef, useState } from 'react'
import { FileSearch, Loader2, Search, UserPlus } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { VatPayerChoice } from '@/components/companies/vat-payer-choice'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { LEGAL_FORM_LABELS, LEGAL_FORMS } from '@/lib/tax-forms'

interface Form {
  nip: string
  name: string
  street: string
  postal_code: string
  city: string
  regon: string
  krs: string
  legal_form: string
  vat_payer: boolean | null
  owner_name: string
  email: string
  phone: string
}

const EMPTY: Form = {
  nip: '',
  name: '',
  street: '',
  postal_code: '',
  city: '',
  regon: '',
  krs: '',
  legal_form: '',
  vat_payer: true,
  owner_name: '',
  email: '',
  phone: '',
}

interface Lookup {
  name?: string
  nip?: string
  regon?: string
  krs?: string
  street?: string
  city?: string
  postalCode?: string
  isVatPayer?: boolean | null
  legalFormKey?: string | null
}

/**
 * Panel Bomba → „Nowy klient od starego biura”: firma klienta z NIP-u (wpisanego albo odczytanego z dokumentu),
 * dane z rejestrów i zaproszenie właściciela e-mailem albo na WhatsApp.
 */
export function NewClientDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  onCreated: (companyId: string) => void
}) {
  const [f, setF] = useState<Form>(EMPTY)
  const [busy, setBusy] = useState<'' | 'file' | 'nip' | 'save'>('')
  const [hint, setHint] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const set = (patch: Partial<Form>) => setF(x => ({ ...x, ...patch }))

  const fill = (c: Lookup | null | undefined, nip?: string | null) => {
    if (!c) {
      if (nip) set({ nip })
      return
    }
    set({
      nip: (c.nip ?? nip ?? '').replace(/\D/g, ''),
      name: c.name ?? '',
      street: c.street ?? '',
      postal_code: c.postalCode ?? '',
      city: c.city ?? '',
      regon: c.regon ?? '',
      krs: c.krs ?? '',
      legal_form: c.legalFormKey ?? '',
      vat_payer: c.isVatPayer ?? null,
    })
  }

  const lookup = async () => {
    const nip = f.nip.replace(/\D/g, '')
    if (!COMPANY_REGISTRY_LOOKUP) return
    if (!hasTaxIdLength(nip)) return toast.error(TAX_ID_T.format)
    setBusy('nip')
    try {
      const r = await fetch(`/api/company-by-nip?nip=${nip}`)
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Nie znaleziono firmy w rejestrach')
      fill(j as Lookup, nip)
      setHint(`Dane z rejestru: ${(j as { source?: string }).source ?? ''}`)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy('')
    }
  }

  const fromFile = async (file: File | undefined) => {
    if (!file) return
    setBusy('file')
    try {
      const fd = new FormData()
      fd.append('file', file)
      const r = await fetch('/api/przeniesienie/nip', { method: 'POST', body: fd })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Nie udało się odczytać pliku')
      if (!j.nip) {
        setHint(j.message ?? 'У цьому файлі не знайдено коду компанії.')
        return
      }
      fill(j.company, j.nip)
      setHint(
        `Код ${j.nip} зчитано з файлу ${file.name}${j.others?.length ? ` (у файлі є також: ${j.others.join(', ')})` : ''}. Перевірте дані.`,
      )
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy('')
    }
  }

  const save = async () => {
    setBusy('save')
    try {
      const r = await fetch('/api/przeniesienie/klient', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...f, legal_form: f.legal_form || null }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Nie udało się założyć klienta')
      if (j.existing) toast.info(`${j.name} już jest na Twojej liście klientów – otwieram ją.`)
      else {
        const inv = j.invite as { emailSent: boolean; whatsappSent: boolean; whatsappLink: string | null } | null
        const parts = [`Klient ${j.name} założony`]
        if (inv?.emailSent) parts.push('zaproszenie poszło e-mailem')
        if (inv?.whatsappSent) parts.push('i na WhatsApp')
        toast.success(parts.join(', '), {
          ...(inv?.whatsappLink
            ? { action: { label: 'Wyślij przez WhatsApp', onClick: () => window.open(inv.whatsappLink!, '_blank') } }
            : {}),
          duration: 10000,
        })
        if (j.inviteError) toast.error(`Zaproszenie: ${j.inviteError}`)
      }
      onCreated(j.companyId)
      setF(EMPTY)
      setHint('')
      onOpenChange(false)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy('')
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <UserPlus className="h-5 w-5 text-orange-700 dark:text-orange-400" /> Nowy klient od starego biura
          </DialogTitle>
          <DialogDescription>
            Zakładasz firmę klienta w MiSK – Ty jesteś w niej księgową. Właściciel dostanie zaproszenie e-mailem albo na
            WhatsApp, a dostęp dopiero wtedy, gdy potwierdzisz, że to on.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <Button variant="outline" className="w-full" onClick={() => fileRef.current?.click()} disabled={busy !== ''}>
            {busy === 'file' ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <FileSearch className="mr-2 h-4 w-4" />
            )}
            Зчитати клієнта з документа (звітність XML, виписка з ЄДР, PDF)
          </Button>
          <input
            ref={fileRef}
            type="file"
            className="hidden"
            onChange={e => {
              fromFile(e.target.files?.[0])
              e.target.value = ''
            }}
          />
          {hint && <p className="rounded-md bg-muted p-2 text-xs text-muted-foreground">{hint}</p>}

          <div>
            <Label>Код покупця</Label>
            <div className="flex gap-2">
              <Input
                aria-label="Код ЄДРПОУ або РНОКПП"
                value={f.nip}
                onChange={e => set({ nip: e.target.value })}
                placeholder="10 cyfr"
              />
              <Button variant="secondary" onClick={lookup} disabled={busy !== ''}>
                {busy === 'nip' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                <span className="ml-1">Pobierz dane</span>
              </Button>
            </div>
          </div>
          <div>
            <Label>Nazwa firmy</Label>
            <Input aria-label="Nazwa firmy" value={f.name} onChange={e => set({ name: e.target.value })} />
          </div>
          <div>
            <Label>Ulica i numer</Label>
            <Input aria-label="Ulica i numer" value={f.street} onChange={e => set({ street: e.target.value })} />
          </div>
          <div className="grid grid-cols-[120px_1fr] gap-2">
            <div>
              <Label>Kod pocztowy</Label>
              <Input
                aria-label="Kod pocztowy"
                value={f.postal_code}
                onChange={e => set({ postal_code: e.target.value })}
              />
            </div>
            <div>
              <Label>Miejscowość</Label>
              <Input aria-label="Miejscowość" value={f.city} onChange={e => set({ city: e.target.value })} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label>Forma prawna</Label>
              <Select value={f.legal_form || 'none'} onValueChange={v => set({ legal_form: v === 'none' ? '' : v })}>
                <SelectTrigger aria-label="Forma prawna">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Nie wiem</SelectItem>
                  {LEGAL_FORMS.map(k => (
                    <SelectItem key={k} value={k}>
                      {LEGAL_FORM_LABELS[k]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <VatPayerChoice id="new-client-vat" value={f.vat_payer} onChange={v => set({ vat_payer: v })} />
          </div>

          <div className="rounded-xl border p-3">
            <div className="mb-2 text-sm font-medium">Zaproszenie dla właściciela (opcjonalnie)</div>
            <div className="space-y-2">
              <Input
                value={f.owner_name}
                onChange={e => set({ owner_name: e.target.value })}
                placeholder="Imię i nazwisko właściciela"
              />
              <Input
                type="email"
                value={f.email}
                onChange={e => set({ email: e.target.value })}
                placeholder="E-mail właściciela"
              />
              <Input
                type="tel"
                value={f.phone}
                onChange={e => set({ phone: e.target.value })}
                placeholder="Telefon (gdy nie ma e-maila – pójdzie WhatsApp)"
              />
              <p className="text-xs text-muted-foreground">
                Zaproszenie możesz też wysłać później z Panelu Bomba (karta „Klient w MiSK”).
              </p>
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Anuluj
          </Button>
          <Button
            className="bg-orange-700 hover:bg-orange-800"
            onClick={save}
            disabled={busy !== '' || !f.name.trim() || f.vat_payer === null || !isValidUaCompanyCode(f.nip)}
          >
            {busy === 'save' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Załóż klienta
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
