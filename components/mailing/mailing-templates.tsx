'use client'

import { useRef, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import type { MailingAct } from '@/components/mailing/mailing-app'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { DEFAULT_TEMPLATES, fillSender, renderTemplate, templateProblem, type TemplateKind } from '@/lib/mailing/core'
import type { MailingState } from '@/lib/mailing/server'

type Draft = { id?: string; kind: TemplateKind; name: string; subject: string; body: string }
const KIND_LABEL: Record<TemplateKind, string> = { ask: 'Pytanie o zgodę', offer: 'Oferta po zgodzie' }
/** Tylko to, co jest inne w każdym mailu. Nadawcę i swoją firmę człowiek ma wpisane zwykłym tekstem. */
const VARS: [string, string][] = [
  ['firma', 'nazwa firmy z listy'],
  ['miasto', 'miasto z listy'],
  ['email', 'adres odbiorcy'],
  ['zrodlo', 'skąd masz adres'],
]

export function MailingTemplates({ state, act, busy }: { state: MailingState; act: MailingAct; busy: boolean }) {
  const [d, setD] = useState<Draft>(() => state.templates[0])
  const bodyRef = useRef<HTMLTextAreaElement>(null)
  const stored = state.templates.find(t => t.id === d.id)
  const dirty = !stored || stored.name !== d.name || stored.subject !== d.subject || stored.body !== d.body
  const problem = templateProblem(d)
  const example = state.contacts.find(c => c.source && c.name) ?? {
    email: 'biuro@firma.pl',
    name: 'Firma Przykładowa',
    city: 'Kraków',
    source: 'firma.pl',
  }
  const preview = renderTemplate(d, example, state.sender)
  const pick = (next: Draft) => {
    if (dirty && !window.confirm('Porzucić niezapisane zmiany?')) return
    setD(next)
  }
  const create = (kind: TemplateKind) => {
    const base = fillSender(
      DEFAULT_TEMPLATES.find(t => t.kind === kind)!,
      state.sender,
    )
    pick({ ...base, name: `${base.name} ${state.templates.filter(t => t.kind === kind).length + 1}` })
  }

  /** Pole wchodzi tam, gdzie stoi kursor */
  const insert = (key: string) => {
    const el = bodyRef.current
    const [from, to] = [el?.selectionStart ?? d.body.length, el?.selectionEnd ?? d.body.length]
    const field = `{{${key}}}`
    setD({ ...d, body: d.body.slice(0, from) + field + d.body.slice(to) })
    requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(from + field.length, from + field.length)
    })
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[16rem_1fr]">
      <div className="space-y-4">
        {(['ask', 'offer'] as const).map(kind => (
          <div key={kind} className="space-y-1">
            <p className="text-sm font-medium">{KIND_LABEL[kind]}</p>
            {state.templates
              .filter(t => t.kind === kind)
              .map(t => (
                <Button
                  key={t.id}
                  variant={t.id === d.id ? 'secondary' : 'ghost'}
                  className="h-auto w-full justify-start text-left whitespace-normal"
                  onClick={() => pick(t)}
                >
                  {t.name}
                </Button>
              ))}
            <Button size="sm" variant="ghost" onClick={() => create(kind)}>
              <Plus className="mr-1 h-4 w-4" />
              Nowy szablon
            </Button>
          </div>
        ))}
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{KIND_LABEL[d.kind]}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="mt-name">Nazwa szablonu</Label>
            <Input id="mt-name" value={d.name} onChange={e => setD({ ...d, name: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mt-subject">Temat</Label>
            <Input id="mt-subject" value={d.subject} onChange={e => setD({ ...d, subject: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mt-body">Treść</Label>
            <Textarea
              ref={bodyRef}
              id="mt-body"
              rows={14}
              value={d.body}
              onChange={e => setD({ ...d, body: e.target.value })}
            />
          </div>
          <p className="text-xs text-muted-foreground">
            Wstaw to, co MiSK wpisze sam dla każdej firmy. Resztę, także podpis, popraw ręcznie w treści.
          </p>
          <div className="flex flex-wrap gap-1.5">
            {VARS.map(([k, label]) => (
              <Button key={k} size="sm" variant="outline" title={`{{${k}}}`} onClick={() => insert(k)}>
                {label}
              </Button>
            ))}
          </div>
          {problem && <p className="text-sm text-destructive">{problem}</p>}
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={busy || !!problem || !dirty || !d.name.trim()}
              onClick={async () => {
                const r = await act({ action: 'template', ...d })
                if (!r) return
                setD({ ...d, id: String(r.id), name: d.name.trim(), subject: d.subject.trim(), body: d.body.trim() })
                toast.success('Zapisano szablon')
              }}
            >
              Zapisz szablon
            </Button>
            {d.id && state.templates.filter(t => t.kind === d.kind).length > 1 && (
              <Button
                variant="ghost"
                disabled={busy}
                onClick={async () => {
                  const r = await act({ action: 'template-delete', id: d.id })
                  if (!r) return
                  setD(r.state.templates[0])
                  toast.success('Usunięto szablon')
                }}
              >
                <Trash2 className="mr-2 h-4 w-4" />
                Usuń szablon
              </Button>
            )}
          </div>
          <div className="rounded-lg bg-muted p-4 text-sm">
            <p className="mb-2 text-xs text-muted-foreground">Podgląd dla: {example.name ?? example.email}</p>
            <p className="font-medium">{preview.subject}</p>
            <p className="mt-2 break-words whitespace-pre-wrap">{preview.text}</p>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
