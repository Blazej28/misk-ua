'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Check, Copy, Loader2, Mail, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Choice, Field } from '@/components/work-agency/ui'
import { api } from '@/lib/http/client'
import {
  cleanText,
  editsMessage,
  findContact,
  hostKey,
  ownEdits,
  ownStart,
  pagePath,
  scriptOnly,
  VERIFY_FILE,
  verifyMessage,
  verifyMeta,
  type OwnEdit,
  type OwnPage,
} from '@/lib/work-agency/own-site'
import type { AgencySite } from '@/lib/work-agency/site'

type Found = { key: 'name' | 'headline' | 'about' | 'phone' | 'email'; label: string; value: string }
interface Loaded {
  /** Każde pobranie = nowa ramka podglądu */
  id: number
  path: string
  doc: string
  texts: string[]
  paths: string[]
  found: Found[]
  /** Strona ma skrypty, więc brak tekstów znaczy zwykle, że treść dopisuje dopiero przeglądarka */
  scripts: boolean
}

const SKIP = 'script,style,textarea,noscript,template,title'

function textNodes(root: Node): Text[] {
  const out: Text[] = []
  const w = root.ownerDocument!.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  while (w.nextNode()) {
    const n = w.currentNode as Text
    if (/[\p{L}\p{N}]/u.test(n.data) && !n.parentElement?.closest(SKIP)) out.push(n)
  }
  return out
}

/** Pobrana strona bez skryptów i ramek; adresy obrazków pełne. Podgląd i tak działa w ramce bez prawa do skryptów. */
function prepare(p: OwnPage, path: string, start: string): Loaded {
  const d = new DOMParser().parseFromString(p.html, 'text/html')
  const abs = (v: string | null) => {
    try {
      return v ? new URL(v, p.url).href : ''
    } catch {
      return ''
    }
  }
  const meta = (s: string) => cleanText(d.querySelector(s)?.getAttribute('content') ?? '')
  const about = meta('meta[name=description]') || meta('meta[property="og:description"]')
  const name = meta('meta[property="og:site_name"]') || cleanText(d.title).split(/\s[|–—-]\s/)[0]
  const scripts = Boolean(d.querySelector('script[src]'))
  d.querySelectorAll(
    'script,noscript,iframe,frame,object,embed,link,base,template,video,audio,picture source,meta[http-equiv]',
  ).forEach(e => e.remove())
  const links = [...d.querySelectorAll('a[href]')].map(a => a.getAttribute('href')!.trim())
  const host = hostKey(new URL(p.url).hostname)
  const paths = new Set(['/', start, path])
  for (const l of links) {
    const u = abs(l)
    if (!/^https?:/.test(u) || hostKey(new URL(u).hostname) !== host) continue
    const x = pagePath(u)
    if (!/\.(?!html?$|php$)[a-z0-9]{2,5}$/i.test(x)) paths.add(x)
  }
  d.querySelectorAll('*').forEach(e => {
    for (const a of [...e.attributes]) if (/^on/i.test(a.name)) e.removeAttribute(a.name)
    const s = e.getAttribute('style')
    if (s?.includes('url('))
      e.setAttribute(
        'style',
        s.replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/g, (_, _q, u) => `url('${abs(u)}')`),
      )
  })
  d.querySelectorAll('img').forEach(i => {
    i.setAttribute('src', abs(i.getAttribute('src') || i.getAttribute('data-src')))
    i.removeAttribute('srcset')
    i.removeAttribute('loading')
  })
  const css = p.css.map(c => {
    const s = d.createElement('style')
    s.textContent = c.replace(/<\//g, '<\\/')
    return s
  })
  d.head.prepend(...css)
  const mark = d.createElement('style')
  mark.textContent =
    '[data-misk-t]{cursor:pointer!important}[data-misk-t]:hover{outline:2px dashed #2563eb!important}[data-misk-z]{outline:2px solid #15803d!important}'
  d.head.append(mark)
  const nodes = textNodes(d.body)
  nodes.forEach(n => n.parentElement?.setAttribute('data-misk-t', ''))
  const texts = [...new Set(nodes.map(n => cleanText(n.data)))]
  const c = findContact(links, texts.join('\n'))
  const found: [Found['key'], string, string | null][] = [
    ['name', 'Nazwa agencji', name],
    ['headline', 'Hasło', cleanText(d.querySelector('h1')?.textContent ?? '')],
    ['about', 'O agencji', about],
    ['phone', 'Telefon', c.phone],
    ['email', 'E-mail', c.email],
  ]
  return {
    id: Date.now(),
    path,
    doc: `<!doctype html>${d.documentElement.outerHTML}`,
    texts,
    scripts,
    paths: [...paths].sort().slice(0, 50),
    found: found.flatMap(([key, label, value]) => (value ? [{ key, label, value }] : [])),
  }
}

function Step({
  n,
  title,
  state,
  children,
}: {
  n: number
  title: string
  state: 'done' | 'now' | 'later'
  children?: ReactNode
}) {
  return (
    <li className="flex gap-3" aria-current={state === 'now' ? 'step' : undefined}>
      <span
        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${
          state === 'done'
            ? 'bg-emerald-700 text-white'
            : state === 'now'
              ? 'bg-primary text-primary-foreground'
              : 'bg-muted text-muted-foreground'
        }`}
      >
        {state === 'done' ? <Check className="h-4 w-4" aria-label="zrobione" /> : n}
      </span>
      <div className="min-w-0 flex-1 space-y-3 pb-2">
        <p className={`pt-0.5 font-medium ${state === 'later' ? 'text-muted-foreground' : ''}`}>{title}</p>
        {children}
      </div>
    </li>
  )
}

/** Własna strona agencji krok po kroku: adres → kod dla informatyka → sprawdzenie → podgląd i zmiana tekstów → wysłanie. */
export function AgencyOwnSite({
  site,
  companyId,
  agency,
  origin,
  busy,
  save,
  reload,
  copy,
  onUse,
}: {
  site: AgencySite
  companyId: string
  agency: string
  origin: string
  busy: boolean
  save: (body: object, ok: string) => Promise<boolean>
  reload: () => Promise<void>
  copy: (text: string, ok: string) => Promise<unknown>
  /** Dana znaleziona na stronie → „Dane agencji” */
  onUse: (key: Found['key'], value: string) => void
}) {
  const own = site.own_url
  const root = own ? new URL(own).origin : ''
  const start = own ? pagePath(own) : '/'
  const verified = Boolean(own && site.own_verified_at)
  const [url, setUrl] = useState(own ?? '')
  const [editUrl, setEditUrl] = useState(!own)
  const [problem, setProblem] = useState('')
  const [working, setWorking] = useState(false)
  const [page, setPage] = useState<Loaded | null>(null)
  const [edits, setEdits] = useState<OwnEdit[]>(() => ownEdits(site.own_edits))
  const [pick, setPick] = useState<{ from: string; to: string } | null>(null)
  const nodes = useRef<{ n: Text; from: string; raw: string }[]>([])
  const form = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const editsRef = useRef(edits)
  editsRef.current = edits

  const saved = useMemo(() => ownEdits(site.own_edits), [site.own_edits])
  const dirty = JSON.stringify(saved) !== JSON.stringify(ownEdits(edits))
  const live = Boolean(
    own && site.embed && site.embed_host && hostKey(site.embed_host) === hostKey(new URL(own).hostname),
  )

  /** Podgląd pokazuje już zmienione teksty */
  const paint = useCallback((list: OwnEdit[], path: string) => {
    const to = new Map(list.filter(e => e.path === path).map(e => [e.from, e.to]))
    for (const x of nodes.current) {
      const v = to.get(x.from)
      x.n.data = v ?? x.raw
      x.n.parentElement?.toggleAttribute('data-misk-z', v !== undefined)
    }
  }, [])
  const change = (list: OwnEdit[]) => {
    setEdits(list)
    if (page) paint(list, page.path)
  }
  const choose = (from: string, path: string, scroll = true) => {
    setPick({ from, to: edits.find(e => e.path === path && e.from === from)?.to ?? from })
    if (scroll) setTimeout(() => form.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50)
  }
  const chooseRef = useRef(choose)
  chooseRef.current = choose

  const run = async (fn: () => Promise<void>) => {
    setWorking(true)
    setProblem('')
    try {
      await fn()
    } catch (e) {
      setProblem((e as Error).message)
    } finally {
      setWorking(false)
    }
  }
  const check = () =>
    run(async () => {
      await api('/api/agencja-pracy/strona/wlasna', {
        method: 'POST',
        body: JSON.stringify({ company_id: companyId, agency }),
      })
      await reload()
      toast.success('Potwierdzone, to Twoja strona.')
    })
  const open = (path: string) =>
    run(async () => {
      const q = new URLSearchParams({ company_id: companyId, agency, path })
      const p = await api<OwnPage>(`/api/agencja-pracy/strona/wlasna?${q}`)
      setPick(null)
      setPage(prepare(p, path, start))
    })

  // Nie czekamy na „load” ramki: przychodzi dopiero po wszystkich obrazkach, a kliknięcia mają działać od razu
  useEffect(() => {
    if (!page) return
    const t = setInterval(() => {
      const d = frame.current?.contentDocument
      if (d?.URL !== 'about:srcdoc' || d.readyState === 'loading') return
      clearInterval(t)
      nodes.current = textNodes(d.body).map(n => ({ n, from: cleanText(n.data), raw: n.data }))
      paint(editsRef.current, page.path)
      d.addEventListener('submit', e => e.preventDefault())
      d.addEventListener('click', e => {
        e.preventDefault()
        const el = (e.target as Element).closest('[data-misk-t]')
        const x = el && nodes.current.find(y => y.n.parentElement === el)
        if (x) chooseRef.current(x.from, page.path)
      })
    }, 50)
    return () => clearInterval(t)
  }, [page, paint])

  const message = own ? verifyMessage(root, site.own_code) : ''
  const changes = own ? editsMessage(root, edits) : ''
  const mail = (subject: string, body: string) =>
    `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
  const step = (n: number): 'done' | 'now' | 'later' => {
    const now = !own || editUrl ? 1 : !verified ? 2 : !page && !saved.length ? 4 : 5
    // Kroki 2 i 3 idą razem: wysyłasz kod i sprawdzasz, czy informatyk go wstawił
    if (now === 2) return n === 1 ? 'done' : n <= 3 ? 'now' : 'later'
    return n < now ? 'done' : n === now ? 'now' : 'later'
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Pobierz moją stronę i zmieniaj na niej teksty</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <p>MiSK pobierze teksty z Twojej strony i pokaże jej podgląd. Zdjęć i układu całej strony stąd nie zmienisz.</p>
        <ol className="space-y-3">
          <Step n={1} title="Wpisz adres swojej strony" state={step(1)}>
            {editUrl ? (
              <div className="flex flex-wrap items-end gap-2">
                <div className="min-w-56 flex-1">
                  <Field
                    id="o-url"
                    label="Adres Twojej strony"
                    placeholder="np. agencja.pl"
                    value={url}
                    onChange={setUrl}
                  />
                </div>
                <Button
                  disabled={busy || !url.trim()}
                  onClick={async () => {
                    const next = ownStart(url)
                    if (!next) return setProblem('Sprawdź adres. Wpisz go tak: agencja.pl')
                    const other = own && hostKey(new URL(own).hostname) !== hostKey(new URL(next).hostname)
                    if (
                      other &&
                      saved.length &&
                      !confirm('Zmiany tekstów z poprzedniej strony zostaną usunięte. Zmienić adres?')
                    )
                      return
                    setProblem('')
                    if (await save({ own_url: next }, 'Zapisano adres.')) {
                      setUrl(next)
                      setEditUrl(false)
                      if (other) {
                        setPage(null)
                        setEdits([])
                      }
                    }
                  }}
                >
                  Zapisz adres
                </Button>
              </div>
            ) : (
              <p className="flex flex-wrap items-center gap-2">
                <span className="break-all">{own}</span>
                <Button size="sm" variant="ghost" onClick={() => setEditUrl(true)}>
                  Zmień
                </Button>
              </p>
            )}
          </Step>

          <Step n={2} title="Wyślij kod potwierdzający informatykowi" state={step(2)}>
            {step(2) === 'now' && (
              <>
                <p>
                  Kod potwierdza, że strona jest Twoja. Informatyk wstawia go raz, niczego to na stronie nie zmienia.
                  Wyślij mu gotową wiadomość.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => void copy(message, 'Skopiowano wiadomość.')}>
                    <Copy className="mr-1.5 h-4 w-4" /> Kopiuj wiadomość z kodem
                  </Button>
                  <Button size="sm" variant="outline" asChild>
                    <a href={mail('Kod potwierdzający do naszej strony', message)}>
                      <Mail className="mr-1.5 h-4 w-4" /> Otwórz w poczcie
                    </a>
                  </Button>
                </div>
                <details>
                  <summary className="cursor-pointer">Wstawiam kod samodzielnie</summary>
                  <div className="mt-2 space-y-2">
                    <p>
                      Plik <code className="break-all">{`${root}/${VERIFY_FILE}`}</code> z tekstem:
                    </p>
                    <pre className="whitespace-pre-wrap break-all rounded-md bg-muted p-3 text-xs">{site.own_code}</pre>
                    <p>albo wpis w nagłówku strony głównej:</p>
                    <pre className="whitespace-pre-wrap break-all rounded-md bg-muted p-3 text-xs">
                      {verifyMeta(site.own_code)}
                    </pre>
                  </div>
                </details>
              </>
            )}
          </Step>

          <Step n={3} title="Gdy informatyk potwierdzi, kliknij „Sprawdź kod”" state={step(3)}>
            {step(3) === 'now' && (
              <Button size="sm" disabled={working} onClick={() => void check()}>
                {working && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Sprawdź kod
              </Button>
            )}
          </Step>

          <Step n={4} title="Pobierz stronę" state={step(4)}>
            {verified && !editUrl && (
              <div className="flex flex-wrap items-end gap-2">
                {page && page.paths.length > 1 && (
                  <div className="min-w-48">
                    <Choice
                      id="o-path"
                      label="Podstrona"
                      value={page.path}
                      options={page.paths.map(p => [p, p === '/' ? 'Strona główna' : p] as const)}
                      onChange={p => void open(p)}
                    />
                  </div>
                )}
                <Button
                  size="sm"
                  variant={page ? 'outline' : 'default'}
                  disabled={working}
                  onClick={() => void open(page?.path ?? start)}
                >
                  {working && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                  {page ? 'Pobierz ponownie' : 'Pobierz stronę'}
                </Button>
              </div>
            )}
            {page && page.found.length > 0 && (
              <div className="space-y-2 rounded-lg border p-3">
                <p className="font-medium">Znalezione na stronie</p>
                {page.found.map(x => (
                  <div key={x.key} className="flex flex-wrap items-center gap-2">
                    <p className="min-w-0 flex-1 basis-56 break-words">
                      <span className="text-muted-foreground">{x.label}:</span> {x.value.slice(0, 300)}
                    </p>
                    {site[x.key] === x.value ? (
                      <span className="text-muted-foreground">Już w danych agencji</span>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        aria-label={`Użyj: ${x.label}`}
                        onClick={async () => {
                          if (await save({ [x.key]: x.value }, `Zapisano: ${x.label}.`)) onUse(x.key, x.value)
                        }}
                      >
                        Użyj
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Step>

          <Step n={5} title="Zmień teksty i wyślij zmiany" state={step(5)}>
            {page && (
              <>
                {page.texts.length < 5 && page.scripts ? (
                  <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-amber-900">
                    Ta strona wczytuje treść dopiero w przeglądarce, więc MiSK prawie nic z niej nie odczytał. Użyj
                    „Własne teksty” w części „Oferty i formularze na mojej stronie”.
                  </p>
                ) : (
                  <p>
                    {page.texts.length < 5 && 'Na tej stronie jest na razie mało tekstu. '}
                    Kliknij w podglądzie tekst, który chcesz zmienić.
                  </p>
                )}
                <iframe
                  key={page.id}
                  ref={frame}
                  title="Podgląd Twojej strony"
                  // Bez allow-scripts: żaden skrypt z pobranej strony się nie uruchomi
                  sandbox="allow-same-origin"
                  srcDoc={page.doc}
                  className="h-[32rem] w-full rounded-lg border bg-white"
                />
                <details>
                  <summary className="cursor-pointer">Lista wszystkich tekstów z tej podstrony</summary>
                  <ul className="mt-2 max-h-72 space-y-1 overflow-y-auto rounded-lg border p-2">
                    {page.texts.map(t => (
                      <li key={t}>
                        <button
                          type="button"
                          className="w-full rounded px-2 py-1 text-left hover:bg-muted"
                          onClick={() => choose(t, page.path)}
                        >
                          {t.slice(0, 200)}
                        </button>
                      </li>
                    ))}
                  </ul>
                </details>
                {pick && (
                  <div ref={form} className="space-y-3 rounded-lg border p-3">
                    <div className="space-y-1">
                      <p className="font-medium">Teraz jest</p>
                      <p className="break-words">{pick.from}</p>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="ap-o-to">Ma być</Label>
                      <Textarea
                        id="ap-o-to"
                        rows={3}
                        maxLength={2000}
                        value={pick.to}
                        onChange={e => setPick({ ...pick, to: e.target.value })}
                      />
                    </div>
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        disabled={!cleanText(pick.to) || cleanText(pick.to) === pick.from}
                        onClick={() => {
                          change(ownEdits([...edits, { path: page.path, ...pick }]))
                          setPick(null)
                        }}
                      >
                        Zmień tekst
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setPick(null)}>
                        Anuluj
                      </Button>
                    </div>
                  </div>
                )}
              </>
            )}
            {verified && edits.length > 0 && (
              <div className="space-y-2">
                <p className="font-medium">Zmienione teksty</p>
                <ul className="space-y-2">
                  {edits.map(e => {
                    const fixed = page?.path === e.path && !page.texts.includes(e.from) && page.texts.includes(e.to)
                    return (
                      <li
                        key={e.path + e.from}
                        className="flex items-start gap-2 rounded-lg border p-3"
                        data-testid="zmiana-tekstu"
                      >
                        <div className="min-w-0 flex-1 space-y-1 break-words">
                          <p className="text-muted-foreground line-through">{e.from}</p>
                          <p>{e.to}</p>
                          <p className="text-xs text-muted-foreground">
                            {e.path === '/' ? 'Strona główna' : e.path}
                            {fixed && ', już poprawione na stałe, możesz usunąć z listy'}
                          </p>
                        </div>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Usuń zmianę: ${e.from.slice(0, 60)}`}
                          onClick={() => change(edits.filter(x => x !== e))}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </li>
                    )
                  })}
                </ul>
              </div>
            )}
            {verified && (edits.length > 0 || dirty) && (
              <>
                <div className="flex flex-wrap gap-2">
                  <Button
                    disabled={busy || !dirty}
                    onClick={() =>
                      void save(
                        { own_edits: edits },
                        live ? 'Zapisano. Strona pokaże zmiany po odświeżeniu.' : 'Zapisano zmiany.',
                      )
                    }
                  >
                    {dirty ? 'Zapisz zmiany' : 'Zmiany zapisane'}
                  </Button>
                  {edits.length > 0 && (
                    <>
                      <Button variant="outline" onClick={() => void copy(changes, 'Skopiowano listę zmian.')}>
                        <Copy className="mr-1.5 h-4 w-4" /> Kopiuj zmiany dla informatyka
                      </Button>
                      <Button variant="outline" asChild>
                        <a href={mail('Zmiany tekstów na naszej stronie', changes)}>
                          <Mail className="mr-1.5 h-4 w-4" /> Otwórz w poczcie
                        </a>
                      </Button>
                    </>
                  )}
                </div>
                {live ? (
                  <p>
                    Na Twojej stronie działa fragment MiSK, więc zapisane zmiany pokażą się na niej same. Google może
                    jeszcze widzieć stary tekst, dopóki informatyk nie poprawi go na stałe.
                  </p>
                ) : (
                  <p>
                    Wyślij listę informatykowi. Żeby zmiany pokazywały się same, włącz fragment w części „Oferty i
                    formularze na mojej stronie” i wklej go na stronie.
                  </p>
                )}
                <details>
                  <summary className="cursor-pointer">Podstrona bez fragmentu z ofertami</summary>
                  <div className="mt-2 space-y-2">
                    <p>Informatyk wkleja na niej sam skrypt. Nic nie dokłada, tylko podmienia teksty:</p>
                    <pre className="whitespace-pre-wrap break-all rounded-md bg-muted p-3 text-xs">
                      {scriptOnly(origin, site.slug)}
                    </pre>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void copy(scriptOnly(origin, site.slug), 'Skopiowano skrypt.')}
                    >
                      <Copy className="mr-1.5 h-4 w-4" /> Kopiuj skrypt
                    </Button>
                  </div>
                </details>
              </>
            )}
          </Step>
        </ol>
        {problem && (
          <p role="alert" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-amber-900">
            {problem}
          </p>
        )}
      </CardContent>
    </Card>
  )
}
