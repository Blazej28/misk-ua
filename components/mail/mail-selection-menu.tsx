'use client'

import { useEffect, useRef, useState } from 'react'
import { BellPlus, Copy, FileDown, Loader2, Send, Sparkles, StickyNote } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { ProjectSelect, type ProjectChoice } from '@/components/invoicing/project-select'
import { appendUploadFile } from '@/lib/storage/staged-upload'
import { NS } from '@/lib/documents/next-actions-texts'
import type { MailSelection } from './mail-frame'

export interface SelectionMailInfo {
  subject: string
  from: string
  fromName: string
  date: string
}

/** Pytanie do MiSKi w pływającym czacie (okno otwiera się z gotowym tekstem). */
export function askMiska(text: string) {
  window.dispatchEvent(new CustomEvent('miska:ask', { detail: { text } }))
}

/** Plik .ics z jednym wydarzeniem i przypomnieniem 15 min wcześniej. */
function icsFile(title: string, body: string, startLocal: string): File {
  const d = new Date(startLocal)
  const stamp = (x: Date) =>
    x
      .toISOString()
      .replace(/[-:]/g, '')
      .replace(/\.\d{3}/, '')
  const esc = (s: string) =>
    s
      .replace(/\\/g, '\\\\')
      .replace(/\n/g, '\\n')
      .replace(/[,;]/g, m => `\\${m}`)
  const end = new Date(d.getTime() + 30 * 60000)
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//MiSK//Poczta//PL',
    'BEGIN:VEVENT',
    `UID:${Date.now()}-${Math.random().toString(36).slice(2)}@misk`,
    `DTSTAMP:${stamp(new Date())}`,
    `DTSTART:${stamp(d)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${esc(title.slice(0, 200))}`,
    `DESCRIPTION:${esc(body.slice(0, 3000))}`,
    'BEGIN:VALARM',
    'TRIGGER:-PT15M',
    'ACTION:DISPLAY',
    `DESCRIPTION:${esc(title.slice(0, 200))}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n')
  return new File([ics], 'przypomnienie.ics', { type: 'text/calendar' })
}

/**
 * Zaznaczony tekst w treści maila: pływający pasek nad zaznaczeniem (albo menu w miejscu prawego kliknięcia):
 * Kopiuj, Zapytaj MiSKę, Wyślij / prześlij, Zrób PDF (zapis w Moich dokumentach + „Co z tym zrobić?”),
 * Dodaj notatkę (do kontrahenta / projektu), Przypomnienie (.ics do kalendarza).
 */
export function MailSelectionMenu({
  sel,
  companyId,
  mail,
  onClose,
  onSend,
  onPdfSaved,
}: {
  sel: MailSelection | null
  companyId: string | null
  mail: SelectionMailInfo
  onClose: () => void
  onSend: (text: string) => void
  onPdfSaved: (docId: string, file: File) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const [pdfBusy, setPdfBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [reminder, setReminder] = useState<string | null>(null)

  useEffect(() => {
    if (!sel) return
    const down = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) onClose()
    }
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('mousedown', down)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('mousedown', down)
      window.removeEventListener('keydown', key)
    }
  }, [sel, onClose])

  const text = sel?.text.trim() ?? ''
  const makePdf = async () => {
    if (!companyId) return
    setPdfBusy(true)
    const tid = toast.loading(NS.pdfBusy)
    try {
      const res = await fetch('/api/poczta/text-pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: mail.subject, meta: [NS.pdfMeta(mail.from, mail.date)], text }),
      })
      if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.error || res.statusText)
      const file = new File([await res.blob()], NS.pdfName(mail.subject), { type: 'application/pdf' })
      const fd = new FormData()
      await appendUploadFile(fd, companyId, file)
      fd.append('companyId', companyId)
      fd.append('documentType', 'other')
      fd.append('description', NS.pdfMeta(mail.from, mail.date).slice(0, 500))
      const up = await fetch('/api/documents/upload', { method: 'POST', body: fd })
      const data = await up.json().catch(() => ({}))
      if (!up.ok || data.success === false || !data.document?.id)
        throw new Error(data.error || data.message || res.statusText)
      toast.dismiss(tid)
      onClose()
      onPdfSaved(String(data.document.id), file)
    } catch (e) {
      toast.error((e as Error).message, { id: tid })
    } finally {
      setPdfBusy(false)
    }
  }

  const items: { key: string; label: string; icon: typeof Copy; run: () => void; busy?: boolean }[] = [
    {
      key: 'copy',
      label: NS.copy,
      icon: Copy,
      run: () => {
        void navigator.clipboard?.writeText(text).then(() => toast.success(NS.copied))
        onClose()
      },
    },
    {
      key: 'ask',
      label: NS.ask,
      icon: Sparkles,
      run: () => {
        askMiska(`${NS.askPrefix}\n„${text.slice(0, 3000)}”`)
        onClose()
      },
    },
    {
      key: 'send',
      label: NS.send,
      icon: Send,
      run: () => {
        onSend(text)
        onClose()
      },
    },
    ...(companyId
      ? [
          { key: 'pdf', label: NS.pdf, icon: FileDown, run: () => void makePdf(), busy: pdfBusy },
          {
            key: 'note',
            label: NS.note,
            icon: StickyNote,
            run: () => {
              setNote(text)
              onClose()
            },
          },
        ]
      : []),
    {
      key: 'reminder',
      label: NS.reminder,
      icon: BellPlus,
      run: () => {
        setReminder(text)
        onClose()
      },
    },
  ]

  const W = sel?.context ? 220 : 470
  const left = sel ? Math.max(8, Math.min(sel.context ? sel.x : sel.x - W / 2, window.innerWidth - W - 8)) : 0
  const top = sel
    ? sel.context
      ? Math.min(sel.y, window.innerHeight - 260)
      : sel.y > 70
        ? sel.y - 48
        : sel.bottom + 8
    : 0

  return (
    <>
      {sel && text && (
        <div
          ref={box}
          role="menu"
          style={{ left, top, width: sel.context ? W : undefined, maxWidth: W }}
          className={`fixed z-50 animate-in fade-in zoom-in-95 rounded-xl border bg-popover text-popover-foreground shadow-xl ${sel.context ? 'flex flex-col p-1' : 'flex flex-wrap items-center gap-0.5 p-1'}`}
        >
          {items.map(i => (
            <button
              key={i.key}
              type="button"
              role="menuitem"
              disabled={i.busy}
              onClick={i.run}
              className={`flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[12.5px] font-medium transition hover:bg-accent disabled:opacity-60 ${sel.context ? 'w-full text-left' : ''} ${i.key === 'ask' ? 'text-fuchsia-700 dark:text-fuchsia-300' : ''}`}
            >
              {i.busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <i.icon className="h-3.5 w-3.5" />}
              {i.label}
            </button>
          ))}
        </div>
      )}
      {note !== null && companyId && (
        <NoteDialog companyId={companyId} text={note} mail={mail} onClose={() => setNote(null)} />
      )}
      {reminder !== null && <ReminderDialog text={reminder} subject={mail.subject} onClose={() => setReminder(null)} />}
    </>
  )
}

function NoteDialog({
  companyId,
  text,
  mail,
  onClose,
}: {
  companyId: string
  text: string
  mail: SelectionMailInfo
  onClose: () => void
}) {
  const [title, setTitle] = useState(mail.subject.slice(0, 200))
  const [body, setBody] = useState(text)
  const [who, setWho] = useState(mail.fromName.slice(0, 300))
  const [projects, setProjects] = useState<ProjectChoice[]>([])
  const [projectId, setProjectId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    fetch(`/api/projects?company_id=${encodeURIComponent(companyId)}`)
      .then(r => (r.ok ? r.json() : { projects: [] }))
      .then(j =>
        setProjects(
          ((j.projects ?? []) as ProjectChoice[]).map(p => ({
            id: p.id,
            name: p.name,
            status: p.status,
            kind: p.kind,
          })),
        ),
      )
      .catch(() => undefined)
  }, [companyId])
  const save = async () => {
    setBusy(true)
    try {
      const fd = new FormData()
      fd.append('companyId', companyId)
      fd.append('documentType', 'note')
      fd.append('documentName', title.trim() || NS.noteTitle)
      fd.append('description', `${body.trim()}\n\n${NS.pdfMeta(mail.from, mail.date)}`.slice(0, 5000))
      if (who.trim()) fd.append('counterparty', who.trim())
      if (projectId) fd.append('projectId', projectId)
      const up = await fetch('/api/documents/upload', { method: 'POST', body: fd })
      const data = await up.json().catch(() => ({}))
      if (!up.ok || data.success === false) throw new Error(data.error || up.statusText)
      toast.success(NS.noteDone, {
        action: data.document?.id
          ? { label: NS.noteTitle, onClick: () => window.open(`/client/documents?doc=${data.document.id}`, '_blank') }
          : undefined,
      })
      onClose()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog open onOpenChange={o => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-lg [&>*]:min-w-0">
        <DialogHeader>
          <DialogTitle>{NS.noteTitle}</DialogTitle>
          <DialogDescription>{NS.noteIntro}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label>{NS.noteName}</Label>
            <Input aria-label={NS.noteName} value={title} onChange={e => setTitle(e.target.value)} maxLength={200} />
          </div>
          <div className="space-y-1.5">
            <Label>{NS.noteText}</Label>
            <Textarea
              aria-label={NS.noteText}
              value={body}
              onChange={e => setBody(e.target.value)}
              rows={6}
              maxLength={4800}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>{NS.noteCounterparty}</Label>
              <Input
                aria-label={NS.noteCounterparty}
                value={who}
                onChange={e => setWho(e.target.value)}
                maxLength={300}
              />
            </div>
            <div className="space-y-1.5">
              <Label>{NS.noteProject}</Label>
              <ProjectSelect projects={projects} value={projectId} onChange={v => setProjectId(v)} />
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            {NS.cancel}
          </Button>
          <Button onClick={save} disabled={busy || !body.trim()}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {NS.noteSave}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function ReminderDialog({ text, subject, onClose }: { text: string; subject: string; onClose: () => void }) {
  const tomorrow = new Date(Date.now() + 86400000)
  tomorrow.setHours(9, 0, 0, 0)
  const pad = (n: number) => String(n).padStart(2, '0')
  const [when, setWhen] = useState(
    `${tomorrow.getFullYear()}-${pad(tomorrow.getMonth() + 1)}-${pad(tomorrow.getDate())}T09:00`,
  )
  const [what, setWhat] = useState(subject.slice(0, 200))
  const save = () => {
    const f = icsFile(what || subject, text, when)
    const url = URL.createObjectURL(f)
    const a = document.createElement('a')
    a.href = url
    a.download = f.name
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 5000)
    toast.success(NS.reminderDone)
    onClose()
  }
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="sm:max-w-md [&>*]:min-w-0">
        <DialogHeader>
          <DialogTitle>{NS.reminderTitle}</DialogTitle>
          <DialogDescription>{NS.reminderIntro}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label>{NS.reminderWhat}</Label>
            <Input aria-label={NS.reminderWhat} value={what} onChange={e => setWhat(e.target.value)} maxLength={200} />
          </div>
          <div className="space-y-1.5">
            <Label>{NS.reminderWhen}</Label>
            <Input
              aria-label={NS.reminderWhen}
              type="datetime-local"
              value={when}
              onChange={e => setWhen(e.target.value)}
            />
          </div>
          <p className="line-clamp-4 rounded-md bg-muted/60 p-2 text-xs text-muted-foreground">{text}</p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {NS.cancel}
          </Button>
          <Button onClick={save} disabled={!when}>
            {NS.reminderSave}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
