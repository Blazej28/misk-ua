'use client'

import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { FileText, Loader2, Paperclip, Sparkles, X, Receipt } from 'lucide-react'
import { toast } from 'sonner'
import { appendUploadFile } from '@/lib/storage/staged-upload'

export interface PolicyFile {
  url: string
  name: string
}

/** Dane polisy odczytane przez AI z pliku (puste pola formularza są nimi uzupełniane). */
export interface ExtractedPolicy {
  policy_number: string | null
  policy_type: string | null
  insurer_name: string | null
  insured_object: string | null
  start_date: string | null
  end_date: string | null
  premium_amount: number | null
  premium_frequency: string | null
}

const ACCEPT = 'application/pdf,image/jpeg,image/png,image/webp'

async function uploadPolicyFile(companyId: string, kind: 'policy' | 'payment', file: File) {
  const fd = new FormData()
  fd.append('company_id', companyId)
  fd.append('kind', kind)
  await appendUploadFile(fd, companyId, file)
  const res = await fetch('/api/insurance-policies/file', { method: 'POST', body: fd })
  const data = await res.json().catch(() => ({}))
  if (!res.ok)
    throw new Error(data.error || (res.status === 413 ? 'Plik jest za duży' : 'Nie udało się przesłać pliku'))
  return data as { url: string; name: string; extracted?: ExtractedPolicy | null; message?: string | null }
}

/** Uzupełnia tylko puste pola formularza danymi z AI. Zwraca nowy stan i liczbę uzupełnionych pól. */
export function fillEmpty<T extends Record<string, unknown>>(
  form: T,
  ex: ExtractedPolicy,
  defaults: Partial<T> = {},
): { form: T; filled: number } {
  const next: Record<string, unknown> = { ...form }
  let filled = 0
  for (const [k, v] of Object.entries(ex)) {
    if (v === null || v === undefined || v === '' || !(k in form)) continue
    const cur = next[k]
    const isEmpty =
      cur === '' ||
      cur === null ||
      cur === undefined ||
      cur === 0 ||
      (k in defaults && cur === (defaults as Record<string, unknown>)[k])
    if (!isEmpty) continue
    next[k] = typeof cur === 'string' && typeof v === 'number' ? String(v) : v
    filled++
  }
  return { form: next as T, filled }
}

export function PolicyFileField(props: {
  companyId: string
  kind: 'policy' | 'payment'
  value: PolicyFile | null
  onChange: (f: PolicyFile | null) => void
  onExtracted?: (ex: ExtractedPolicy) => void
  onBusyChange?: (busy: boolean) => void
  label: string
  hint?: string
  required?: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)

  const pick = async (file: File | undefined) => {
    if (!file) return
    setBusy(true)
    props.onBusyChange?.(true)
    try {
      const r = await uploadPolicyFile(props.companyId, props.kind, file)
      props.onChange({ url: r.url, name: r.name })
      if (props.kind === 'policy') {
        if (r.extracted) props.onExtracted?.(r.extracted)
        else if (r.message) toast.info(r.message)
      }
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
      props.onBusyChange?.(false)
      if (input.current) input.current.value = ''
    }
  }

  const Icon = props.kind === 'payment' ? Receipt : FileText
  return (
    <div>
      <Label>
        {props.label}
        {props.required ? ' *' : ''}
      </Label>
      {props.hint && <p className="text-xs text-muted-foreground mt-0.5">{props.hint}</p>}
      <input ref={input} type="file" accept={ACCEPT} className="hidden" onChange={e => pick(e.target.files?.[0])} />
      {props.value ? (
        <div className="mt-1.5 flex items-center gap-2 rounded-md border px-3 py-2 text-sm">
          <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
          <a
            href={props.value.url}
            target="_blank"
            rel="noreferrer"
            className="min-w-0 flex-1 truncate hover:underline"
          >
            {props.value.name}
          </a>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="h-6 w-6"
            onClick={() => props.onChange(null)}
            aria-label="Usuń plik"
          >
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      ) : (
        <Button
          type="button"
          variant="outline"
          className="mt-1.5 w-full justify-start"
          disabled={busy}
          onClick={() => input.current?.click()}
        >
          {busy ? (
            <Loader2 className="h-4 w-4 mr-2 animate-spin" />
          ) : props.kind === 'policy' ? (
            <Sparkles className="h-4 w-4 mr-2" />
          ) : (
            <Paperclip className="h-4 w-4 mr-2" />
          )}
          {busy
            ? props.kind === 'policy'
              ? 'Odczytuję dane z pliku…'
              : 'Przesyłam…'
            : 'Dodaj plik (PDF lub zdjęcie, do 50 MB)'}
        </Button>
      )}
    </div>
  )
}

/** Dołączenie potwierdzenia płatności do istniejącej polisy (karta / tabela). */
export function AttachPaymentButton(props: {
  companyId: string
  policyId: string
  onDone: (f: PolicyFile) => void
  size?: 'sm' | 'default'
}) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const pick = async (file: File | undefined) => {
    if (!file) return
    setBusy(true)
    try {
      const r = await uploadPolicyFile(props.companyId, 'payment', file)
      const res = await fetch('/api/insurance-policies', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: props.policyId,
          payment_confirmation_url: r.url,
          payment_confirmation_name: r.name,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Nie udało się zapisać potwierdzenia')
      toast.success('Potwierdzenie płatności dołączone')
      props.onDone({ url: r.url, name: r.name })
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }
  return (
    <>
      <input ref={input} type="file" accept={ACCEPT} className="hidden" onChange={e => pick(e.target.files?.[0])} />
      <Button
        type="button"
        size={props.size ?? 'sm'}
        variant="outline"
        disabled={busy}
        onClick={() => input.current?.click()}
      >
        {busy ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Paperclip className="h-4 w-4 mr-1.5" />}
        Dołącz potwierdzenie płatności
      </Button>
    </>
  )
}
