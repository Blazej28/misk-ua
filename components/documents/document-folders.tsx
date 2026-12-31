'use client'

import { useEffect, useState } from 'react'
import { FolderPlus, Loader2, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { CONTRACT_CATEGORIES } from '@/lib/contracts/categories'
import { AUTO_FOLDERS, customFolderKey, folderLabel, type CustomFolder } from '@/lib/contracts/folders'

export interface OwnContractChoice {
  id: string
  title: string
  category: string
}

/** Teczki firmy (własne) i umowy z „Umowy” do przypinania dokumentów. */
export function useDocumentFolders(companyId: string | null | undefined) {
  const [folders, setFolders] = useState<CustomFolder[]>([])
  const [contracts, setContracts] = useState<OwnContractChoice[]>([])
  const [ready, setReady] = useState(true)
  const reload = async () => {
    if (!companyId) return
    const q = encodeURIComponent(companyId)
    const [f, c] = await Promise.allSettled([
      fetch(`/api/documents/folders?company_id=${q}`).then(r => r.json()),
      fetch(`/api/contracts?company_id=${q}`).then(r => (r.ok ? r.json() : { contracts: [] })),
    ])
    if (f.status === 'fulfilled') {
      setFolders(f.value.folders ?? [])
      setReady(f.value.ready !== false)
    }
    if (c.status === 'fulfilled')
      setContracts(
        ((c.value.contracts ?? []) as { id: string; title: string; category: string; source: string }[])
          .filter(x => x.source === 'own')
          .map(x => ({ id: x.id, title: x.title, category: x.category })),
      )
  }
  useEffect(() => {
    reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId])
  return { folders, contracts, ready, reload, setFolders }
}

/** Wszystkie teczki do wyboru: kategorie umów, polisy, faktury, podatki, własne. */
export function folderOptions(folders: CustomFolder[]) {
  return [
    ...CONTRACT_CATEGORIES.map(c => ({ key: c.key as string, label: c.label as string })),
    ...AUTO_FOLDERS.filter(f => f.key !== 'bank').map(f => ({ key: f.key as string, label: f.label as string })),
    ...folders.map(f => ({ key: customFolderKey(f.id), label: f.name })),
  ]
}

export async function createFolder(companyId: string, name: string): Promise<CustomFolder> {
  const res = await fetch('/api/documents/folders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ company_id: companyId, name }),
  })
  const j = await res.json().catch(() => ({}))
  if (!res.ok || !j.folder) throw new Error(j.error || 'Nie udało się utworzyć teczki')
  return j.folder as CustomFolder
}

/** Okno „Teczka dokumentu”: wybór teczki i (opcjonalnie) umowy, do której dokument należy. */
export function DocumentFolderDialog({
  companyId,
  doc,
  folders,
  contracts,
  onClose,
  onSaved,
  onFolderCreated,
}: {
  companyId: string
  doc: { id: string; name: string; folderKey: string | null; autoFolder: string | null; contractId: string | null }
  folders: CustomFolder[]
  contracts: OwnContractChoice[]
  onClose: () => void
  onSaved: () => Promise<void> | void
  onFolderCreated: (f: CustomFolder) => void
}) {
  const [key, setKey] = useState(doc.folderKey ?? doc.autoFolder ?? '')
  const [contractId, setContractId] = useState(doc.contractId ?? '')
  const [newName, setNewName] = useState('')
  const [busy, setBusy] = useState(false)
  const options = folderOptions(folders)
  const inFolder = contracts.filter(c => c.category === key)

  const save = async (folderKey: string | null, contract: string | null) => {
    setBusy(true)
    try {
      const res = await fetch(`/api/documents/${doc.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folder_key: folderKey, company_contract_id: contract }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok || !j.success) throw new Error(j.error || 'Nie udało się zapisać')
      toast.success(folderKey ? `Dokument w teczce „${folderLabel(folderKey, folders)}”` : 'Dokument bez teczki')
      await onSaved()
      onClose()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const addFolder = async () => {
    if (!newName.trim()) return
    setBusy(true)
    try {
      const f = await createFolder(companyId, newName)
      onFolderCreated(f)
      setKey(customFolderKey(f.id))
      setContractId('')
      setNewName('')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Teczka dokumentu</DialogTitle>
          <DialogDescription className="break-all">{doc.name}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label>Teczka</Label>
            <Select
              value={key || 'none'}
              onValueChange={v => {
                setKey(v === 'none' ? '' : v)
                setContractId('')
              }}
            >
              <SelectTrigger aria-label="Teczka">
                <SelectValue placeholder="Wybierz teczkę" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">— bez teczki —</SelectItem>
                {options.map(o => (
                  <SelectItem key={o.key} value={o.key}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {inFolder.length > 0 && (
            <div className="space-y-1">
              <Label>Do której umowy (opcjonalnie)</Label>
              <Select value={contractId || 'none'} onValueChange={v => setContractId(v === 'none' ? '' : v)}>
                <SelectTrigger aria-label="Do której umowy (opcjonalnie)">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">— tylko teczka —</SelectItem>
                  {inFolder.map(c => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Dokument pokaże się w oknie tej umowy w Moje dokumenty → Umowy.
              </p>
            </div>
          )}
          <div className="space-y-1">
            <Label>Nowa teczka</Label>
            <div className="flex gap-2">
              <Input
                aria-label="Nowa teczka"
                value={newName}
                onChange={e => setNewName(e.target.value)}
                placeholder="np. Sprawy sądowe"
                onKeyDown={e => e.key === 'Enter' && addFolder()}
              />
              <Button type="button" variant="outline" onClick={addFolder} disabled={busy || !newName.trim()}>
                <FolderPlus className="mr-1 h-4 w-4" /> Utwórz
              </Button>
            </div>
          </div>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Anuluj
          </Button>
          <Button onClick={() => save(key || null, contractId || null)} disabled={busy}>
            {busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />} Zapisz
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Okno „Własne teczki”: dodawanie i usuwanie teczek firmy. */
export function ManageFoldersDialog({
  companyId,
  folders,
  onClose,
  onChanged,
}: {
  companyId: string
  folders: CustomFolder[]
  onClose: () => void
  onChanged: () => Promise<void> | void
}) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const add = async () => {
    if (!name.trim()) return
    setBusy(true)
    try {
      await createFolder(companyId, name)
      setName('')
      await onChanged()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const remove = async (f: CustomFolder) => {
    if (!window.confirm(`Usunąć teczkę „${f.name}”? Dokumenty z niej zostaną, tylko bez teczki.`)) return
    setBusy(true)
    try {
      const res = await fetch(`/api/documents/folders?id=${f.id}`, { method: 'DELETE' })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || 'Nie udało się usunąć teczki')
      await onChanged()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Własne teczki</DialogTitle>
          <DialogDescription>
            Teczki firmy obok stałych (umowy, polisy, faktury). Widać je też w Moje dokumenty → Umowy.
          </DialogDescription>
        </DialogHeader>
        <ul className="space-y-1">
          {folders.length === 0 && <li className="text-sm text-muted-foreground">Nie ma jeszcze własnych teczek.</li>}
          {folders.map(f => (
            <li key={f.id} className="flex items-center justify-between gap-2 text-sm">
              {f.name}
              <Button
                size="icon"
                variant="ghost"
                onClick={() => remove(f)}
                disabled={busy}
                aria-label={`Usuń teczkę ${f.name}`}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </li>
          ))}
        </ul>
        <div className="flex gap-2">
          <Input
            value={name}
            onChange={e => setName(e.target.value)}
            placeholder="Nazwa nowej teczki"
            onKeyDown={e => e.key === 'Enter' && add()}
          />
          <Button onClick={add} disabled={busy || !name.trim()}>
            <FolderPlus className="mr-1 h-4 w-4" /> Dodaj
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
