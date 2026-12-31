'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Copy, Loader2, Pencil, Plus, Trash2, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Choice, Field, type Shared } from '@/components/work-agency/ui'
import { AgencyOwnSite } from '@/components/work-agency/own-site'
import { AgencyEmbed } from '@/components/work-agency/website-embed'
import { api } from '@/lib/http/client'
import { hostKey, ownStart } from '@/lib/work-agency/own-site'
import {
  DEFAULT_COLOR,
  jobFromOrder,
  jobHidden,
  type AgencyJob,
  type AgencySite,
  type SiteData,
} from '@/lib/work-agency/site'

const COLORS = [
  [DEFAULT_COLOR, 'Morski'],
  ['#1d4ed8', 'Niebieski'],
  ['#1e3a5f', 'Granatowy'],
  ['#15803d', 'Zielony'],
  ['#b91c1c', 'Czerwony'],
  ['#9a3412', 'Rudy'],
  ['#6d28d9', 'Fioletowy'],
  ['#1f2937', 'Grafitowy'],
] as const

const KEYS = ['name', 'headline', 'phone', 'whatsapp', 'email', 'address', 'hours', 'notify_email', 'about'] as const
type SiteForm = Record<(typeof KEYS)[number] | 'color' | 'logo_data', string>
const siteForm = (s: AgencySite | null, company: string): SiteForm => ({
  ...(Object.fromEntries(KEYS.map(k => [k, s?.[k] ?? ''])) as Record<(typeof KEYS)[number], string>),
  ...(s ? {} : { name: company }),
  color: s?.color ?? DEFAULT_COLOR,
  logo_data: s?.logo_data ?? '',
})

/** Zanim cokolwiek zapisano: agencja podaje sam adres swojej strony, reszta jest pusta. */
const NO_SITE = { own_url: null, own_code: '', own_verified_at: null, own_edits: [] } as unknown as AgencySite

const JOB_KEYS = ['title', 'city', 'pay', 'start_text', 'description', 'expires_on', 'order_id'] as const
type JobForm = Record<(typeof JOB_KEYS)[number], string> & { id: string; temp: boolean }
const jobForm = (j?: Partial<AgencyJob>): JobForm => ({
  ...(Object.fromEntries(JOB_KEYS.map(k => [k, j?.[k] ?? ''])) as Record<(typeof JOB_KEYS)[number], string>),
  id: j?.id ?? '',
  temp: j?.temp ?? true,
})

/** Logo zmniejszone w przeglądarce do 600×240. */
async function logoUrl(file: File): Promise<string> {
  const bmp = await createImageBitmap(file).catch(() => {
    throw new Error('Wybierz obrazek PNG, JPG albo WebP.')
  })
  const scale = Math.min(1, 600 / bmp.width, 240 / bmp.height)
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(bmp.width * scale))
  c.height = Math.max(1, Math.round(bmp.height * scale))
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
  return c.toDataURL('image/png')
}

const copy = (text: string, ok: string) =>
  navigator.clipboard.writeText(text).then(
    () => toast.success(ok),
    () => toast.error('Nie udało się skopiować.'),
  )

/** Instrukcja dla osoby, która prowadzi stronę agencji poza MiSK. */
const instructions = (url: string, key: string) => `Podłączenie strony agencji pracy do programu MiSK

Wszystkie żądania wysyłaj z serwera strony, nigdy z przeglądarki, z nagłówkiem:
x-misk-key: ${key}
Klucz trzymaj w zmiennej środowiskowej na serwerze.

1. Oferty i dane kontaktowe
GET ${url}
Odpowiedź JSON: name, headline, about, phone, whatsapp, email, address, hours, kraz_number,
jobs: [{ id, title, city, pay, start, description, temp }]. Odświeżaj co kilka minut.
Przy ofertach pokaż kraz_number, a przy temp = true napis „Praca tymczasowa”.

2. Formularz „Szukam pracy”
POST ${url}  (Content-Type: application/json)
{ "kind": "candidate", "name": "…", "phone": "…", "consent": true,
  "email": "…", "contact_via": "phone | whatsapp | viber | telegram", "citizenship": "UA",
  "job": "…", "job_id": "id oferty", "city": "…", "message": "…" }

3. Formularz „Szukam pracowników”
POST ${url}
{ "kind": "company", "company": "…", "name": "…", "phone": "…", "job": "…", "headcount": 5,
  "consent": true, "email": "…", "city": "…", "message": "…" }

Wymagane: name, phone, consent, a przy firmie też company i job. Zapisane = 201 { "ok": true }.
Błąd formularza = 400 { "error": "opis po polsku", "code": "pole" }, za dużo zgłoszeń = 429.`

export function AgencyWebsite({ d, companyId, today }: Shared) {
  const [data, setData] = useState<SiteData | null>(null)
  const [failed, setFailed] = useState('')
  const [f, setF] = useState<SiteForm | null>(null)
  const [job, setJob] = useState<JobForm | null>(null)
  const [busy, setBusy] = useState(false)
  const logo = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    try {
      const r = await api<SiteData>(
        `/api/agencja-pracy/strona?company_id=${encodeURIComponent(companyId)}&agency=${d.agency}`,
      )
      setData(r)
      setF(old => old ?? siteForm(r.site, r.company))
    } catch (e) {
      setFailed((e as Error).message)
    }
  }, [companyId, d.agency])
  useEffect(() => void load(), [load])

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true)
    try {
      await fn()
      await load()
      toast.success(ok)
      return true
    } catch (e) {
      toast.error((e as Error).message)
      return false
    } finally {
      setBusy(false)
    }
  }
  const saveSite = (body: object, ok: string) =>
    act(
      () =>
        api('/api/agencja-pracy/strona', {
          method: 'PUT',
          body: JSON.stringify({ company_id: companyId, agency: d.agency, ...body }),
        }),
      ok,
    )
  /** Pierwszy zapis samego adresu: nazwę agencji bierzemy z adresu strony (tashir.pl → „Tashir”), chyba że już je wpisano. */
  const saveOwn = async (body: object, ok: string) => {
    const url = 'own_url' in body ? ownStart(body.own_url) : null
    if (data?.site || !data || !f || !url) return saveSite(body, ok)
    const label = hostKey(new URL(url).hostname).split('.')[0]
    const auto = siteForm(null, data.company)
    const next = {
      ...f,
      name: f.name && f.name !== auto.name ? f.name : label[0].toUpperCase() + label.slice(1),
    }
    if (!(await saveSite({ ...next, ...body }, ok))) return false
    setF(next)
    return true
  }
  const patchJob = (id: string, body: object, ok: string) =>
    act(() => api(`/api/agencja-pracy/ogloszenia/${id}`, { method: 'PATCH', body: JSON.stringify(body) }), ok)

  if (failed)
    return <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{failed}</p>
  if (!data || !f) return <Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" />
  const { site, jobs } = data
  const origin = typeof window === 'undefined' ? '' : window.location.origin
  const apiUrl = site && `${origin}/api/public/agencja-pracy/${site.slug}`
  const field = (k: (typeof KEYS)[number], label: string, placeholder?: string) => (
    <Field id={`s-${k}`} label={label} placeholder={placeholder} value={f[k]} onChange={v => setF({ ...f, [k]: v })} />
  )
  const jf = (k: (typeof JOB_KEYS)[number], label: string, placeholder?: string, type?: string) =>
    job && (
      <Field
        id={`j-${k}`}
        label={label}
        placeholder={placeholder}
        type={type}
        value={job[k]}
        onChange={v => setJob({ ...job, [k]: v })}
      />
    )
  const openOrders = d.orders.filter(o => o.status === 'new' || o.status === 'active')

  const ownSite = (
    <AgencyOwnSite
      site={site ?? NO_SITE}
      companyId={companyId}
      agency={d.agency}
      origin={origin}
      busy={busy}
      save={saveOwn}
      reload={load}
      copy={copy}
      onUse={(k, v) => setF(x => x && { ...x, [k]: v })}
    />
  )

  return (
    <>
      {ownSite}

      {site && (
        <Card>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center justify-between gap-2 text-base">
              Ogłoszenia
              {!job && (
                <Button size="sm" onClick={() => setJob(jobForm())}>
                  <Plus className="mr-1.5 h-4 w-4" /> Nowe ogłoszenie
                </Button>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {job && (
              <div className="space-y-3 rounded-lg border p-3">
                <div className="grid gap-3 sm:grid-cols-3">
                  <Choice
                    id="j-order"
                    label="Z zamówienia firmy"
                    value={job.order_id}
                    empty="bez zamówienia"
                    options={openOrders.map(o => [o.id, `${o.client_name}: ${o.job}`] as const)}
                    onChange={v => {
                      const o = openOrders.find(x => x.id === v)
                      setJob(o && !job.id ? { ...job, ...jobFromOrder(o) } : { ...job, order_id: v })
                    }}
                  />
                  {jf('title', 'Tytuł', 'np. Pracownik magazynu')}
                  {jf('city', 'Miejscowość')}
                  {jf('pay', 'Wynagrodzenie', 'np. 32 грн brutto za godzinę')}
                  {jf('start_text', 'Początek pracy', 'np. od zaraz')}
                  {jf('expires_on', 'Pokazuj do', undefined, 'date')}
                </div>
                <div className="space-y-1">
                  <Label htmlFor="ap-j-description">Opis pracy</Label>
                  <Textarea
                    id="ap-j-description"
                    rows={5}
                    placeholder="Co się robi, w jakich godzinach, czy jest zakwaterowanie, czego wymagasz"
                    value={job.description}
                    onChange={e => setJob({ ...job, description: e.target.value })}
                  />
                </div>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={job.temp}
                    onChange={e => setJob({ ...job, temp: e.target.checked })}
                  />
                  Praca tymczasowa (przepisy każą to napisać w ogłoszeniu)
                </label>
                <p className="text-sm text-muted-foreground">Nazwy klienta nie pokazujemy na stronie.</p>
                <div className="flex gap-2">
                  <Button
                    disabled={busy || !job.title.trim()}
                    onClick={async () => {
                      const { id, ...body } = job
                      const ok = await act(
                        () =>
                          api(id ? `/api/agencja-pracy/ogloszenia/${id}` : '/api/agencja-pracy/ogloszenia', {
                            method: id ? 'PATCH' : 'POST',
                            body: JSON.stringify({ company_id: companyId, agency: d.agency, ...body }),
                          }),
                        'Zapisano ogłoszenie.',
                      )
                      if (ok) setJob(null)
                    }}
                  >
                    Zapisz ogłoszenie
                  </Button>
                  <Button variant="ghost" onClick={() => setJob(null)}>
                    Anuluj
                  </Button>
                </div>
              </div>
            )}
            {!jobs.length && !job && (
              <p className="text-sm text-muted-foreground">
                Nie ma jeszcze ogłoszeń. Najszybciej zrobisz je z zamówienia firmy: program sam wpisze stanowisko,
                miejsce i stawkę.
              </p>
            )}
            {jobs.map(j => {
              const why = jobHidden(j, d.orders, d.settings.kraz_number, today)
              return (
                <div key={j.id} className="flex flex-wrap items-center gap-2 border-t pt-3" data-testid="ogloszenie">
                  <div className="mr-auto min-w-0">
                    <p className="font-medium">
                      {j.title}{' '}
                      <Badge
                        variant="secondary"
                        className={why ? 'bg-slate-200 text-slate-800' : 'bg-emerald-100 text-emerald-900'}
                      >
                        {why ? `nie widać: ${why}` : 'na stronie'}
                      </Badge>
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {[j.city, j.pay, j.start_text].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() =>
                      void patchJob(
                        j.id,
                        { published: !j.published },
                        j.published ? 'Zdjęto ze strony.' : 'Ogłoszenie wraca na stronę.',
                      )
                    }
                  >
                    {j.published ? 'Zdejmij' : 'Pokaż'}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    aria-label={`Edytuj: ${j.title}`}
                    onClick={() => setJob(jobForm(j))}
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    aria-label={`Usuń: ${j.title}`}
                    onClick={() => {
                      if (window.confirm(`Usunąć ogłoszenie: ${j.title}?`))
                        void act(
                          () => api(`/api/agencja-pracy/ogloszenia/${j.id}`, { method: 'DELETE' }),
                          'Usunięto ogłoszenie.',
                        )
                    }}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              )
            })}
            {!d.settings.kraz_number && jobs.length > 0 && (
              <p className="text-sm text-amber-700 dark:text-amber-400">
                Ogłoszenia pokażą się, gdy wpiszesz numer KRAZ w zakładce „Obowiązki agencji”. Agencja musi podawać go w
                ogłoszeniach.
              </p>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Dane agencji</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Nazwa i logo są na górze modułu i na fakturach agencji. Resztę pokazuje fragment z ofertami na Twojej
            stronie, gdy go włączysz.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            {field('name', 'Nazwa agencji')}
            {field('headline', 'Hasło', 'np. Praca w Polsce od zaraz')}
            <Choice
              id="s-color"
              label="Kolor przycisków"
              value={f.color}
              options={COLORS}
              onChange={v => setF({ ...f, color: v })}
            />
            {field('phone', 'Telefon', '+380')}
            {field('whatsapp', 'WhatsApp', '+380')}
            {field('email', 'E-mail na stronie')}
            {field('notify_email', 'Zgłoszenia wysyłaj na', 'puste = e-mail na stronie')}
            {field('address', 'Adres biura')}
            {field('hours', 'Godziny otwarcia', 'np. pn.–pt. 8:00–16:00')}
          </div>
          <div className="space-y-1">
            <Label htmlFor="ap-s-about">O agencji</Label>
            <Textarea id="ap-s-about" rows={4} value={f.about} onChange={e => setF({ ...f, about: e.target.value })} />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {f.logo_data && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={f.logo_data} alt="Logo" className="h-12 rounded border bg-white object-contain p-1" />
            )}
            <input
              ref={logo}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              aria-label="Plik z logo"
              onChange={async e => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (!file) return
                try {
                  const logo_data = await logoUrl(file)
                  setF(x => x && { ...x, logo_data })
                } catch (x) {
                  toast.error((x as Error).message)
                }
              }}
            />
            <Button size="sm" variant="outline" onClick={() => logo.current?.click()}>
              <Upload className="mr-1.5 h-4 w-4" /> {f.logo_data ? 'Zmień logo' : 'Dodaj logo'}
            </Button>
            {f.logo_data && (
              <Button size="sm" variant="ghost" onClick={() => setF({ ...f, logo_data: '' })}>
                Usuń logo
              </Button>
            )}
          </div>
          <Button disabled={busy} onClick={() => void saveSite(f, 'Zapisano dane agencji.')}>
            Zapisz dane
          </Button>
        </CardContent>
      </Card>

      {site && apiUrl && (
        <AgencyEmbed
          site={site}
          origin={origin}
          busy={busy}
          save={saveSite}
          copy={copy}
          serverInstructions={instructions(apiUrl, site.site_key)}
        />
      )}
    </>
  )
}
