'use client'

import { useState } from 'react'
import { Loader2, Send } from 'lucide-react'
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
import { api } from '@/lib/http/client'
import type { ProtocolProject } from './site-protocol-form'

/**
 * Projekt (budowa), którego nie ma na liście protokolanta:
 * - gdy firma ustawiła mu zleceniodawcę (clientName), protokolant dodaje projekt sam – od razu z tym zleceniodawcą,
 * - bez zleceniodawcy prosi firmę o dostęp (firma przypisuje projekt albo go zakłada).
 */
export function ProjectRequestDialog({
  companyId,
  companyName,
  clientName,
  internal = false,
  open,
  onOpenChange,
  onSent,
  onCreated,
}: {
  companyId: string
  companyName: string
  /** Zleceniodawca z zaproszenia: wtedy „Dodaj projekt” zamiast prośby. */
  clientName?: string | null
  /** Protokolant z własnej firmy: dodaje projekt jak firma, z dowolnym zleceniodawcą. */
  internal?: boolean
  open: boolean
  onOpenChange: (v: boolean) => void
  onSent?: () => void
  onCreated?: (project: ProtocolProject) => void
}) {
  const [name, setName] = useState('')
  const [note, setNote] = useState('')
  const [contract, setContract] = useState('')
  const [busy, setBusy] = useState(false)
  const [forceRequest, setForceRequest] = useState(false)
  const [buyer, setBuyer] = useState('')
  const [buyerNip, setBuyerNip] = useState('')
  const create = (internal || !!clientName) && !forceRequest

  const add = async () => {
    setBusy(true)
    try {
      const r = await api<{ project: ProtocolProject; existing?: boolean }>('/api/protokolant/projects', {
        method: 'POST',
        body: JSON.stringify({
          company_id: companyId,
          name,
          contract_number: contract,
          ...(internal ? { buyer_name: buyer, buyer_nip: buyerNip } : {}),
        }),
      })
      toast.success(
        r.existing
          ? `Projekt „${r.project.name}” już jest na Twojej liście – wybrano go`
          : `Dodano projekt „${r.project.name}”`,
      )
      setName('')
      setContract('')
      onOpenChange(false)
      onCreated?.(r.project)
    } catch (e) {
      const msg = (e as Error).message
      toast.error(msg)
      if (/Poproś o inny projekt/.test(msg)) setForceRequest(true)
    } finally {
      setBusy(false)
    }
  }

  const send = async () => {
    setBusy(true)
    try {
      await api('/api/protokolant/requests', {
        method: 'POST',
        body: JSON.stringify({ company_id: companyId, project_name: name, note }),
      })
      toast.success('Wysłano prośbę do firmy', {
        description: 'Gdy firma przyzna dostęp, projekt pojawi się na Twojej liście.',
      })
      setName('')
      setNote('')
      onOpenChange(false)
      onSent?.()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (create)
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Dodaj projekt (budowę)</DialogTitle>
            <DialogDescription>
              {internal
                ? `Projekt pojawi się od razu na Twojej liście i w Projektach firmy ${companyName}.`
                : `Projekt dostanie zleceniodawcę ${clientName}. Pojawi się od razu na Twojej liście, a firma ${companyName} zobaczy go w swoich projektach.`}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>Nazwa projektu lub budowy</Label>
              <Input
                aria-label="Nazwa projektu lub budowy"
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder="np. Central Park, budynek B"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Umowa nr (opcjonalnie)</Label>
              <Input
                aria-label="Umowa nr (opcjonalnie)"
                value={contract}
                onChange={e => setContract(e.target.value)}
                placeholder="np. 12/2026"
              />
            </div>
            {internal && (
              <>
                <div className="space-y-1.5">
                  <Label>Zleceniodawca (opcjonalnie)</Label>
                  <Input
                    aria-label="Zleceniodawca (opcjonalnie)"
                    value={buyer}
                    onChange={e => setBuyer(e.target.value)}
                    autoComplete="off"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Kod ЄДРПОУ / РНОКПП zleceniodawcy (opcjonalnie)</Label>
                  <Input
                    aria-label="NIP zleceniodawcy (opcjonalnie)"
                    value={buyerNip}
                    onChange={e => setBuyerNip(e.target.value)}
                    inputMode="numeric"
                    autoComplete="off"
                  />
                </div>
              </>
            )}
          </div>
          {/* Długi link po lewej zawija się, a przycisk zostaje w oknie (wcześniej stopka rozpychała okno) */}
          <DialogFooter className="min-w-0 flex-wrap items-center gap-2 sm:justify-between">
            <Button
              variant="link"
              className="h-auto min-w-0 whitespace-normal px-0 text-left text-sm text-muted-foreground"
              onClick={() => setForceRequest(true)}
            >
              To projekt innego zleceniodawcy – poproś firmę
            </Button>
            <Button className="shrink-0" disabled={busy || !name.trim()} onClick={add}>
              {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Send className="mr-1.5 h-4 w-4" />} Dodaj
              projekt
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Poproś o dostęp do projektu</DialogTitle>
          <DialogDescription>
            Firma {companyName} dostanie prośbę i przypisze Ci projekt, do którego chcesz sporządzić protokół.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label>Projekt lub budowa</Label>
            <Input
              aria-label="Projekt lub budowa"
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="np. Osiedle Słoneczne, budynek B"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Wiadomość do firmy (opcjonalnie)</Label>
            <Textarea
              aria-label="Wiadomość do firmy (opcjonalnie)"
              rows={3}
              value={note}
              onChange={e => setNote(e.target.value)}
              placeholder="np. zakres prac, numer umowy"
            />
          </div>
        </div>
        <DialogFooter>
          <Button disabled={busy || !name.trim()} onClick={send}>
            {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Send className="mr-1.5 h-4 w-4" />} Wyślij
            prośbę
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
