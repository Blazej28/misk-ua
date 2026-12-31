'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Loader2, Save, Upload, ImageOff } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { signatureHtml, type SignatureTheme } from '@/lib/email/signature'

interface Sig {
  enabled: boolean
  full_name: string
  phone: string
  company_lines: string
  show_logo: boolean
  theme: SignatureTheme
  logo: string | null
}
interface Member {
  user_id: string
  name: string
  email: string
  is_me: boolean
  signature: (Sig & { updated_at: string }) | null
  suggested: { full_name: string; phone: string }
}
interface Data {
  canManageAll: boolean
  members: Member[]
  defaults: { company_lines: string }
  companyLogo: string | null
}

const LOGO_LIMIT = 500_000

/**
 * Ustawienia → „Adres e-mail firmy” → „Stopki maili pracowników”: każda osoba ma własną stopkę (imię, telefon, dane firmy, logo),
 * dodawaną do odpowiedzi wysyłanych z adresu firmy. Właściciel i Administrator edytują stopki wszystkich, reszta tylko swoją.
 */
export function EmailSignaturesCard({ companyId }: { companyId: string }) {
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [userId, setUserId] = useState<string>('')
  const [form, setForm] = useState<Sig | null>(null)
  const [logoChanged, setLogoChanged] = useState(false)
  const [saving, setSaving] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const load = async (keepUser?: string) => {
    setError(null)
    const r = await fetch(`/api/email-signatures?companyId=${encodeURIComponent(companyId)}`)
    const j = await r.json().catch(() => ({}))
    if (!r.ok) {
      setError(j.error || 'Nie udało się wczytać stopek.')
      return
    }
    setData(j as Data)
    const pick = (j as Data).members.find(m => m.user_id === keepUser) ?? (j as Data).members[0]
    if (pick) select(pick, j as Data)
  }

  const select = (m: Member, d: Data = data!) => {
    setUserId(m.user_id)
    setLogoChanged(false)
    setForm(
      m.signature
        ? { ...m.signature }
        : {
            enabled: true,
            full_name: m.suggested.full_name,
            phone: m.suggested.phone,
            company_lines: d.defaults.company_lines,
            show_logo: true,
            theme: 'dark',
            logo: null,
          },
    )
  }

  useEffect(() => {
    setData(null)
    setForm(null)
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId])

  const member = data?.members.find(m => m.user_id === userId)
  const logoForPreview = form ? form.logo || data?.companyLogo || null : null
  const preview = useMemo(() => (form ? signatureHtml({ ...form }, logoForPreview) : ''), [form, logoForPreview])

  const onFile = (f: File | undefined) => {
    if (!f) return
    if (!/^image\/(png|jpeg|webp)$/.test(f.type)) return toast.error('Logo musi być obrazkiem PNG, JPG lub WebP.')
    if (f.size > LOGO_LIMIT) return toast.error('Logo może mieć najwyżej ok. 500 KB.')
    const reader = new FileReader()
    reader.onload = () => {
      setForm(s => (s ? { ...s, logo: String(reader.result), show_logo: true } : s))
      setLogoChanged(true)
    }
    reader.readAsDataURL(f)
  }

  const save = async () => {
    if (!form) return
    setSaving(true)
    try {
      const { logo, ...rest } = form
      const r = await fetch('/api/email-signatures', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId, userId, ...rest, ...(logoChanged ? { logo } : {}) }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Nie udało się zapisać stopki.')
      toast.success('Stopka zapisana')
      await load(userId)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Stopki maili pracowników</CardTitle>
        <CardDescription>
          Stopka dodawana na końcu odpowiedzi wysyłanych z adresu firmy („Odpowiedz” przy mailu). Każda osoba ma własną:
          imię, telefon, dane firmy i logo.
          {data &&
            !data.canManageAll &&
            ' Możesz zmienić swoją stopkę; stopki innych zmienia Właściciel albo Administrator.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && <p className="text-sm text-destructive">{error}</p>}
        {!data && !error && (
          <p className="flex items-center text-sm text-muted-foreground">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Wczytuję…
          </p>
        )}
        {data && form && (
          <>
            {data.members.length > 1 && (
              <div className="space-y-1.5">
                <Label>Osoba</Label>
                <Select value={userId} onValueChange={v => select(data.members.find(m => m.user_id === v)!)}>
                  <SelectTrigger aria-label="Osoba" className="w-full sm:w-80">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {data.members.map(m => (
                      <SelectItem key={m.user_id} value={m.user_id}>
                        {m.name || m.email}
                        {m.is_me ? ' (Ty)' : ''}
                        {m.signature ? '' : ' – bez stopki'}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className="flex items-center gap-2">
              <Switch id="sig-enabled" checked={form.enabled} onCheckedChange={v => setForm({ ...form, enabled: v })} />
              <Label htmlFor="sig-enabled">Dodawaj stopkę do odpowiedzi</Label>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="sig-name">Imię i nazwisko</Label>
                <Input
                  id="sig-name"
                  value={form.full_name}
                  maxLength={120}
                  onChange={e => setForm({ ...form, full_name: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sig-phone">Telefon</Label>
                <Input
                  id="sig-phone"
                  value={form.phone}
                  maxLength={60}
                  placeholder="np. 733 987 008"
                  onChange={e => setForm({ ...form, phone: e.target.value })}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sig-lines">Dane firmy (każda informacja w nowej linii)</Label>
              <Textarea
                id="sig-lines"
                rows={6}
                maxLength={1200}
                value={form.company_lines}
                onChange={e => setForm({ ...form, company_lines: e.target.value })}
                placeholder={'ТОВ «ФІРМА»\n01001 Київ\nвул. Вулиця, 1\nтел. +380 …\nЄДРПОУ: …'}
              />
              <Button
                type="button"
                variant="link"
                size="sm"
                className="h-auto px-0 text-xs"
                onClick={() => setForm({ ...form, company_lines: data.defaults.company_lines })}
              >
                Wstaw dane firmy z aplikacji
              </Button>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <Switch
                    id="sig-logo"
                    checked={form.show_logo}
                    onCheckedChange={v => setForm({ ...form, show_logo: v })}
                  />
                  <Label htmlFor="sig-logo">Logo w stopce</Label>
                </div>
                <p className="text-xs text-muted-foreground">
                  {form.logo
                    ? 'Własne logo tej stopki.'
                    : data.companyLogo
                      ? 'Logo firmy z Ustawień faktur.'
                      : 'Firma nie ma logo w Ustawieniach faktur – wgraj własne.'}
                </p>
                <div className="flex flex-wrap gap-2">
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={e => onFile(e.target.files?.[0])}
                  />
                  <Button type="button" size="sm" variant="outline" onClick={() => fileRef.current?.click()}>
                    <Upload className="mr-1.5 h-4 w-4" /> Wgraj logo
                  </Button>
                  {form.logo && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setForm({ ...form, logo: null })
                        setLogoChanged(true)
                      }}
                    >
                      <ImageOff className="mr-1.5 h-4 w-4" /> Użyj logo firmy
                    </Button>
                  )}
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>Tło stopki</Label>
                <Select value={form.theme} onValueChange={v => setForm({ ...form, theme: v as SignatureTheme })}>
                  <SelectTrigger aria-label="Tło stopki" className="w-full sm:w-48">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="dark">Ciemne</SelectItem>
                    <SelectItem value="light">Jasne</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Podgląd</Label>
              <div className="overflow-x-auto rounded-md border bg-white p-3">
                {/* signatureHtml zamienia wszystkie wpisane teksty na bezpieczny HTML (esc) */}
                <div dangerouslySetInnerHTML={{ __html: preview }} />
              </div>
            </div>

            <Button onClick={save} disabled={saving}>
              {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Save className="mr-1.5 h-4 w-4" />}
              Zapisz stopkę{member && !member.is_me ? ` (${member.name || member.email})` : ''}
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  )
}
