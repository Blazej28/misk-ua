'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { FileScan, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { browserSupabase } from '@/lib/supabase/lazy-client'
import { api } from './api'

const TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']

/**
 * „Z protokołu”: wgranie protokołu odbioru robót (PDF / zdjęcie) → AI tworzy szkic faktury
 * (nabywca, pozycje, kwoty, VAT, projekt) i otwiera go do sprawdzenia. Wystawienie zostaje po stronie użytkownika.
 */
export function ProtocolUploadButton({ companyId }: { companyId: string }) {
  const router = useRouter()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)

  const upload = async (file: File | undefined) => {
    if (!file) return
    const mime = (file.type || '').replace('image/jpg', 'image/jpeg')
    if (!TYPES.includes(mime)) return toast.error('Protokół dodaj jako PDF albo zdjęcie (JPG, PNG)')
    if (file.size > 20 * 1024 * 1024) return toast.error('Plik może mieć najwyżej 20 MB')
    setBusy(true)
    try {
      const prep = await api<{ path: string; token: string }>('/api/invoicing/invoices/from-protocol', {
        method: 'POST',
        body: JSON.stringify({ action: 'prepare', company_id: companyId, file_name: file.name, size: file.size }),
      })
      const { error } = await (
        await browserSupabase()
      ).storage
        .from('invoice-attachments')
        .uploadToSignedUrl(prep.path, prep.token, file, { contentType: mime })
      if (error) throw new Error(`Nie udało się wysłać pliku: ${error.message}`)
      const r = await api<{ id: string }>('/api/invoicing/invoices/from-protocol', {
        method: 'POST',
        body: JSON.stringify({
          action: 'read',
          company_id: companyId,
          path: prep.path,
          file_name: file.name,
          mime_type: mime,
        }),
      })
      toast.success('Szkic faktury gotowy – sprawdź dane i kliknij „Wystaw”')
      router.push(`/invoices/sales/${r.id}`)
    } catch (e) {
      toast.error((e as Error).message)
      setBusy(false)
    } finally {
      if (input.current) input.current.value = ''
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed p-4 text-sm">
      <FileScan className="h-5 w-5 shrink-0 text-primary" />
      <p className="min-w-0 flex-1 text-muted-foreground">
        Masz protokół odbioru robót? Wgraj go, a AI przygotuje szkic faktury (nabywca, prace, kwoty, VAT, projekt). Ten
        sam protokół możesz też wysłać na WhatsApp (z dopiskiem „wystaw fakturę”).
      </p>
      <input
        ref={input}
        type="file"
        accept={TYPES.join(',')}
        className="hidden"
        onChange={e => upload(e.target.files?.[0])}
      />
      <Button variant="outline" onClick={() => input.current?.click()} disabled={busy}>
        {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileScan className="mr-2 h-4 w-4" />}
        {busy ? 'Odczytuję protokół…' : 'Z protokołu (AI)'}
      </Button>
    </div>
  )
}
