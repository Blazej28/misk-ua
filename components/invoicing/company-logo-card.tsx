'use client'

import { useEffect, useRef, useState } from 'react'
import { ImageIcon, Loader2, Trash2, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { api } from './api'

export const LOGO_CHANGED_EVENT = 'company-logo-changed'

/** Zmniejsza obrazek do max 600×240 i zwraca PNG (lub JPEG dla zdjęć) jako data URL. */
async function toDataUrl(file: File): Promise<string> {
  const src = await new Promise<string>((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(new Error('Nie udało się odczytać pliku'))
    r.readAsDataURL(file)
  })
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image()
    i.onload = () => resolve(i)
    i.onerror = () => reject(new Error('To nie jest obsługiwany obrazek'))
    i.src = src
  })
  const scale = Math.min(1, 600 / img.width, 240 / img.height)
  const w = Math.max(1, Math.round(img.width * scale))
  const h = Math.max(1, Math.round(img.height * scale))
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  c.getContext('2d')!.drawImage(img, 0, 0, w, h)
  let out = c.toDataURL('image/png')
  if (out.length > 600_000) out = c.toDataURL('image/jpeg', 0.85)
  return out
}

/** Karta „Logo firmy” w ustawieniach faktur. Logo trafia na fakturę i do menu aplikacji. */
export function CompanyLogoCard({ companyId }: { companyId: string }) {
  const [logo, setLogo] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    api<{ logo: string | null }>(`/api/invoicing/settings/logo?company_id=${companyId}`)
      .then(r => setLogo(r.logo))
      .catch(() => setLogo(null))
  }, [companyId])

  const save = async (value: string | null) => {
    setBusy(true)
    try {
      await api('/api/invoicing/settings/logo', {
        method: 'PUT',
        body: JSON.stringify({ company_id: companyId, logo: value }),
      })
      setLogo(value)
      window.dispatchEvent(new CustomEvent(LOGO_CHANGED_EVENT, { detail: { companyId, logo: value } }))
      toast.success(value ? 'Logo zapisane' : 'Logo usunięte')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const onFile = async (file?: File) => {
    if (!file) return
    if (!file.type.startsWith('image/')) return toast.error('Wybierz plik graficzny (PNG, JPG, SVG, WebP)')
    if (file.size > 10 * 1024 * 1024) return toast.error('Plik jest za duży (max 10 MB)')
    try {
      await save(await toDataUrl(file))
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Logo firmy</CardTitle>
        <CardDescription>
          Pojawi się na fakturach (podgląd i PDF) oraz na górnym pasku i na liście firm.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <div
          className="flex h-24 w-full items-center justify-center rounded-lg border border-dashed bg-white p-2 sm:w-60"
          onDragOver={e => e.preventDefault()}
          onDrop={e => {
            e.preventDefault()
            void onFile(e.dataTransfer.files?.[0])
          }}
        >
          {logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logo} alt="Logo firmy" className="max-h-full max-w-full object-contain" />
          ) : (
            <span className="flex items-center gap-2 text-sm text-muted-foreground">
              <ImageIcon className="h-4 w-4" /> Brak logo
            </span>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            ref={input}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/svg+xml"
            className="hidden"
            onChange={e => {
              void onFile(e.target.files?.[0])
              e.target.value = ''
            }}
          />
          <Button type="button" variant="outline" onClick={() => input.current?.click()} disabled={busy}>
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
            {logo ? 'Zmień logo' : 'Wgraj logo'}
          </Button>
          {logo && (
            <Button type="button" variant="ghost" onClick={() => save(null)} disabled={busy}>
              <Trash2 className="mr-2 h-4 w-4" /> Usuń
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
