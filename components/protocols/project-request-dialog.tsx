'use client'

import { useState } from 'react'
import { Loader2, Send } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { api } from '@/components/invoicing/api'

/** Protokolant prosi firmę o dostęp do projektu (budowy), którego nie ma na jego liście. */
export function ProjectRequestDialog({
  companyId,
  companyName,
  open,
  onOpenChange,
  onSent,
}: {
  companyId: string
  companyName: string
  open: boolean
  onOpenChange: (v: boolean) => void
  onSent?: () => void
}) {
  const [name, setName] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  const send = async () => {
    setBusy(true)
    try {
      await api('/api/protokolant/requests', { method: 'POST', body: JSON.stringify({ company_id: companyId, project_name: name, note }) })
      toast.success('Wysłano prośbę do firmy', { description: 'Gdy firma przyzna dostęp, projekt pojawi się na Twojej liście.' })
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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Poproś o dostęp do projektu</DialogTitle>
          <DialogDescription>Firma {companyName} dostanie prośbę i przypisze Ci projekt, do którego chcesz sporządzić protokół.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label>Projekt lub budowa</Label>
            <Input value={name} onChange={e => setName(e.target.value)} placeholder="np. Osiedle Słoneczne, budynek B" />
          </div>
          <div className="space-y-1.5">
            <Label>Wiadomość do firmy (opcjonalnie)</Label>
            <Textarea rows={3} value={note} onChange={e => setNote(e.target.value)} placeholder="np. zakres prac, numer umowy" />
          </div>
        </div>
        <DialogFooter>
          <Button disabled={busy || !name.trim()} onClick={send}>
            {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Send className="mr-1.5 h-4 w-4" />} Wyślij prośbę
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
