'use client'

import { useEffect, useState } from 'react'
import { Copy, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Choice, Field } from '@/components/work-agency/ui'
import { APP_LOCALE } from '@/lib/country'
import {
  EMBED_LAYOUTS,
  EMBED_PARTS,
  embedConfig,
  embedMessage,
  embedSnippet,
  MAX_FIELDS,
  type EmbedConfig,
} from '@/lib/work-agency/embed'
import { toSlug, type AgencySite } from '@/lib/work-agency/site'

type MiskWindow = Window & { __miskAgencja?: { reload: () => void } }

/** Podgląd tym samym skryptem, który agencja wkleja u siebie. */
function Preview({ slug, version }: { slug: string; version: string }) {
  useEffect(() => {
    const w = window as MiskWindow
    if (w.__miskAgencja) return w.__miskAgencja.reload()
    const s = document.createElement('script')
    s.src = '/agencja.js'
    s.async = true
    document.body.append(s)
  }, [slug, version])
  return (
    <div className="rounded-lg border bg-white p-4 text-slate-900" data-testid="podglad-fragmentu" data-no-i18n>
      <div data-misk-agencja={slug} />
    </div>
  )
}

/** „Oferty i formularze na mojej stronie”: fragment do wklejenia raz, a potem układ i teksty zmieniane w MiSK. */
export function AgencyEmbed({
  site,
  origin,
  busy,
  save,
  copy,
  serverInstructions,
}: {
  site: AgencySite
  origin: string
  busy: boolean
  save: (body: object, ok: string) => Promise<boolean>
  copy: (text: string, ok: string) => Promise<unknown>
  serverInstructions: string
}) {
  const [c, setC] = useState<EmbedConfig>(() => embedConfig(site.embed_config))
  const snippet = embedSnippet(origin, site.slug)
  const setField = (i: number, x: Partial<EmbedConfig['fields'][number]>) =>
    setC({ ...c, fields: c.fields.map((f, n) => (n === i ? { ...f, ...x } : f)) })
  const seen =
    site.embed_host &&
    site.embed_seen_at &&
    `${site.embed_host}, ostatnio ${new Date(site.embed_seen_at).toLocaleString(APP_LOCALE, { dateStyle: 'short', timeStyle: 'short' })}`

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Oferty i formularze na mojej stronie</CardTitle>
      </CardHeader>
      <CardContent className="space-y-5 text-sm">
        <p>
          Twoja strona zostaje tam, gdzie jest (GoDaddy, WordPress, Vercel i inne). Raz wklejasz na niej krótki
          fragment, a oferty, kontakt, teksty i układ zmieniasz potem tutaj. Zgłoszenia trafiają do „Kandydaci” i „Firmy
          i zamówienia”.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <div className="mr-auto">
            <p className="font-medium">{site.embed ? 'Fragment jest włączony' : 'Fragment jest wyłączony'}</p>
            {site.embed && (
              <p className="text-muted-foreground">
                {seen ? `Działa na stronie: ${seen}` : 'Nie widzimy go jeszcze na żadnej stronie.'}
              </p>
            )}
          </div>
          <Button
            size="sm"
            variant={site.embed ? 'outline' : 'default'}
            disabled={busy}
            onClick={() =>
              void save(
                { embed: !site.embed },
                site.embed ? 'Fragment wyłączony.' : 'Fragment włączony. Teraz wklej go na swojej stronie.',
              )
            }
          >
            {site.embed ? 'Wyłącz fragment' : 'Włącz fragment'}
          </Button>
        </div>

        {site.embed && (
          <>
            <div className="space-y-2">
              <p className="font-medium">Fragment do wklejenia</p>
              <pre className="whitespace-pre-wrap break-all rounded-md bg-muted p-3 text-xs">{snippet}</pre>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => void copy(snippet, 'Skopiowano fragment.')}>
                  <Copy className="mr-1.5 h-4 w-4" /> Kopiuj fragment
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    void copy(
                      embedMessage(origin, site.slug, embedConfig(site.embed_config).fields),
                      'Skopiowano wiadomość.',
                    )
                  }
                >
                  <Copy className="mr-1.5 h-4 w-4" /> Kopiuj wiadomość dla informatyka
                </Button>
              </div>
            </div>

            <fieldset className="space-y-2">
              <legend className="font-medium">Co pokazać na Twojej stronie</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {EMBED_PARTS.map(([k, label]) => (
                  <label key={k} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={c.show[k]}
                      onChange={e => setC({ ...c, show: { ...c.show, [k]: e.target.checked } })}
                    />
                    {label}
                  </label>
                ))}
              </div>
              <div className="max-w-xs pt-1">
                <Choice
                  id="e-layout"
                  label="Układ ofert"
                  value={c.layout}
                  options={EMBED_LAYOUTS}
                  onChange={v => setC({ ...c, layout: v as EmbedConfig['layout'] })}
                />
              </div>
            </fieldset>

            <div className="space-y-3">
              <p className="font-medium">Własne teksty</p>
              <p className="text-muted-foreground">
                Dowolny tekst, który chcesz zmieniać na swojej stronie z MiSK, np. promocja albo cennik. Informatyk raz
                oznacza miejsce na stronie nazwą tekstu, a treść wpisujesz tutaj. Tak samo można wstawić telefon czy
                adres.
              </p>
              {c.fields.map((f, i) => (
                <div key={i} className="space-y-2 rounded-lg border p-3" data-testid="wlasny-tekst">
                  <div className="flex items-end gap-2">
                    <div className="flex-1">
                      <Field
                        id={`e-key-${i}`}
                        label="Nazwa tekstu"
                        placeholder="np. promocja"
                        value={f.key}
                        onChange={v => setField(i, { key: v })}
                      />
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`Usuń tekst: ${f.key || i + 1}`}
                      onClick={() => setC({ ...c, fields: c.fields.filter((_, n) => n !== i) })}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor={`ap-e-value-${i}`}>Treść</Label>
                    <Textarea
                      id={`ap-e-value-${i}`}
                      rows={2}
                      maxLength={2000}
                      value={f.value}
                      onChange={e => setField(i, { value: e.target.value })}
                    />
                  </div>
                  {toSlug(f.key) && (
                    <p className="break-all text-xs text-muted-foreground">
                      Miejsce na stronie: <code>{`<span data-misk-pole="${toSlug(f.key)}"></span>`}</code>
                    </p>
                  )}
                </div>
              ))}
              {c.fields.length < MAX_FIELDS && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setC({ ...c, fields: [...c.fields, { key: '', value: '' }] })}
                >
                  <Plus className="mr-1.5 h-4 w-4" /> Dodaj tekst
                </Button>
              )}
            </div>

            <Button
              disabled={busy}
              onClick={() => void save({ embed_config: c }, 'Zapisano. Twoja strona pokaże zmiany po odświeżeniu.')}
            >
              Zapisz wygląd i teksty
            </Button>

            <div className="space-y-2">
              <p className="font-medium">Podgląd</p>
              <p className="text-muted-foreground">
                Tak wygląda zapisany fragment. Na Twojej stronie przejmie jej czcionkę i kolor tekstu.
              </p>
              <Preview
                slug={site.slug}
                version={JSON.stringify([
                  site.embed_config,
                  site.color,
                  site.name,
                  site.headline,
                  site.about,
                  site.phone,
                  site.whatsapp,
                  site.email,
                  site.address,
                  site.hours,
                ])}
              />
            </div>
          </>
        )}

        <details>
          <summary className="cursor-pointer font-medium">Dla programisty: zupełnie własny wygląd</summary>
          <div className="mt-2 space-y-2">
            <p>
              Strona może też sama pobierać dane z serwera i pokazywać je po swojemu. W instrukcji jest tajny klucz,
              więc nie publikuj jej.
            </p>
            <Button size="sm" variant="outline" onClick={() => void copy(serverInstructions, 'Skopiowano instrukcję.')}>
              <Copy className="mr-1.5 h-4 w-4" /> Kopiuj instrukcję
            </Button>
          </div>
        </details>
      </CardContent>
    </Card>
  )
}
