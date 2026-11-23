'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  Check,
  Copy,
  Crown,
  Loader2,
  Mail,
  MoreHorizontal,
  Pencil,
  Phone,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  ASSIGNABLE_ROLES,
  DEFAULT_PERMISSIONS,
  PERMISSIONS,
  TEAM_ROLE_HINTS,
  TEAM_ROLE_LABELS,
  roleLabel,
  type Permission,
  type TeamRole,
} from '@/lib/team'

interface Member {
  id: string
  user_id: string
  name: string
  email: string
  phone: string | null
  last_login_at: string | null
  role: string
  permissions: Permission[]
  is_me: boolean
}
interface Invitation {
  id: string
  email: string
  role: string
  created_at: string
  expires_at: string | null
  expired: boolean
  link: string | null
}
interface JoinRequest {
  id: string
  name: string
  email: string
  message: string | null
  created_at: string
}
interface TeamData {
  company: { id: string; name: string; nip: string | null }
  canManage: boolean
  isSuperAdmin: boolean
  myRole: string | null
  members: Member[]
  invitations: Invitation[]
  requests: JoinRequest[]
}

type Editor =
  | { mode: 'invite'; email: string; role: TeamRole; permissions: Permission[] }
  | { mode: 'approve'; request: JoinRequest; role: TeamRole; permissions: Permission[] }
  | { mode: 'edit'; member: Member; role: TeamRole; permissions: Permission[] }

const fmt = (s: string) => new Date(s).toLocaleDateString('pl-PL')

async function call(url: string, init?: RequestInit) {
  const res = await fetch(url, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || data.success === false) throw new Error(data.error || 'Nie udało się')
  return data
}

function copy(text: string) {
  navigator.clipboard?.writeText(text).then(
    () => toast.success('Skopiowano link'),
    () => toast.error('Nie udało się skopiować'),
  )
}

/**
 * Zespół firmy z bazy: członkowie, prośby o dostęp i zaproszenia.
 * Używane na stronach „Użytkownicy i uprawnienia”, „Dostępy firmy” oraz w panelu superadmina.
 */
export function TeamManager({ companyId }: { companyId: string }) {
  const [data, setData] = useState<TeamData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [editor, setEditor] = useState<Editor | null>(null)
  const [busy, setBusy] = useState(false)
  const [createdLink, setCreatedLink] = useState<{ link: string; email: string; emailSent: boolean } | null>(null)
  const [phoneEdit, setPhoneEdit] = useState<{ member: Member; phone: string } | null>(null)

  const savePhone = async () => {
    if (!phoneEdit) return
    setBusy(true)
    try {
      await call(`/api/team/members/${phoneEdit.member.id}/phone`, {
        method: 'PUT',
        body: JSON.stringify({ phone: phoneEdit.phone }),
      })
      toast.success(phoneEdit.phone.trim() ? 'Zapisano numer WhatsApp' : 'Usunięto numer WhatsApp')
      setPhoneEdit(null)
      await load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Nie udało się')
    } finally {
      setBusy(false)
    }
  }

  const load = useCallback(async () => {
    try {
      const d = await call(`/api/team?companyId=${encodeURIComponent(companyId)}`)
      setData(d)
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Błąd')
    }
  }, [companyId])

  useEffect(() => {
    setData(null)
    load()
  }, [load])

  const strong = !!data && (data.isSuperAdmin || data.myRole === 'company_owner' || data.myRole === 'company_admin')
  const isOwnerActor = !!data && (data.isSuperAdmin || data.myRole === 'company_owner')

  const saveEditor = async () => {
    if (!editor) return
    setBusy(true)
    try {
      if (editor.mode === 'invite') {
        const res = await call('/api/team/invitations', {
          method: 'POST',
          body: JSON.stringify({
            companyId,
            email: editor.email,
            role: editor.role,
            permissions: editor.permissions,
          }),
        })
        setCreatedLink({ link: res.link, email: editor.email, emailSent: res.emailSent })
      } else if (editor.mode === 'approve') {
        await call(`/api/team/requests/${editor.request.id}`, {
          method: 'POST',
          body: JSON.stringify({ action: 'approve', role: editor.role, permissions: editor.permissions }),
        })
        toast.success(`${editor.request.name || editor.request.email} ma teraz dostęp`)
      } else {
        await call(`/api/team/members/${editor.member.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ role: editor.role, permissions: editor.permissions }),
        })
        toast.success('Zapisano uprawnienia')
      }
      setEditor(null)
      await load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Nie udało się')
    } finally {
      setBusy(false)
    }
  }

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn()
      toast.success(ok)
      await load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Nie udało się')
    }
  }

  if (error) {
    return (
      <Card>
        <CardContent className="p-6 text-sm text-muted-foreground">{error}</CardContent>
      </Card>
    )
  }
  if (!data) {
    return (
      <div className="flex items-center justify-center p-10 text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin mr-2" /> Ładowanie zespołu…
      </div>
    )
  }

  const roleChoices: TeamRole[] = (ASSIGNABLE_ROLES as readonly TeamRole[]).filter(
    r => strong || r !== 'company_admin',
  )
  const permissionChoices = PERMISSIONS.filter(p => strong || p.key !== 'team')

  return (
    <div className="space-y-6">
      {data.canManage && data.requests.length > 0 && (
        <Card className="border-amber-300/60">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <UserPlus className="h-5 w-5 text-amber-600" />
              Prośby o dostęp ({data.requests.length})
            </CardTitle>
            <CardDescription>Te osoby chcą dołączyć do firmy. Zdecyduj, co mogą robić.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {data.requests.map(r => (
              <div key={r.id} className="flex flex-col gap-3 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="font-medium">{r.name || r.email}</div>
                  <div className="text-xs text-muted-foreground">
                    {r.email} · {fmt(r.created_at)}
                  </div>
                  {r.message && <div className="mt-1 text-sm italic text-muted-foreground">„{r.message}”</div>}
                </div>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    onClick={() =>
                      setEditor({ mode: 'approve', request: r, role: 'viewer', permissions: [...DEFAULT_PERMISSIONS.viewer] })
                    }
                  >
                    <Check className="h-4 w-4 mr-1" /> Akceptuj
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      act(
                        () => call(`/api/team/requests/${r.id}`, { method: 'POST', body: JSON.stringify({ action: 'reject' }) }),
                        'Odrzucono prośbę',
                      )
                    }
                  >
                    <X className="h-4 w-4 mr-1" /> Odrzuć
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
          <div>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Users className="h-5 w-5" /> Osoby z dostępem ({data.members.length})
            </CardTitle>
            <CardDescription>{data.company.name}</CardDescription>
          </div>
          {data.canManage && (
            <Button
              size="sm"
              onClick={() =>
                setEditor({ mode: 'invite', email: '', role: 'viewer', permissions: [...DEFAULT_PERMISSIONS.viewer] })
              }
            >
              <UserPlus className="h-4 w-4 mr-2" /> Zaproś osobę
            </Button>
          )}
        </CardHeader>
        <CardContent className="divide-y">
          {data.members.map(m => (
            <div key={m.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{m.name}</span>
                  {m.is_me && <span className="text-xs text-muted-foreground">(Ty)</span>}
                  <Badge variant="secondary" className="gap-1">
                    {m.role === 'company_owner' ? <Crown className="h-3 w-3" /> : <ShieldCheck className="h-3 w-3" />}
                    {roleLabel(m.role)}
                  </Badge>
                </div>
                <div className="text-xs text-muted-foreground">
                  {m.email}
                  {m.last_login_at ? ` · ostatnio ${fmt(m.last_login_at)}` : ' · jeszcze się nie logował(a)'}
                </div>
                <button
                  type="button"
                  className="mt-0.5 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground disabled:cursor-default"
                  disabled={!data.canManage && !m.is_me}
                  onClick={() => setPhoneEdit({ member: m, phone: m.phone ?? '' })}
                  title="Numer, z którego osoba pisze do aplikacji przez WhatsApp"
                >
                  <Phone className="h-3 w-3" />
                  {m.phone ? `WhatsApp: ${m.phone}` : 'brak numeru WhatsApp'}
                  {(data.canManage || m.is_me) && <Pencil className="h-3 w-3 opacity-60" />}
                </button>
                <div className="mt-1 flex flex-wrap gap-1">
                  {m.permissions.length === 0 ? (
                    <span className="text-xs text-muted-foreground">tylko podgląd</span>
                  ) : (
                    m.permissions.map(p => (
                      <Badge key={p} variant="outline" className="text-[11px] font-normal">
                        {PERMISSIONS.find(x => x.key === p)?.label ?? p}
                      </Badge>
                    ))
                  )}
                </div>
              </div>
              {data.canManage && !m.is_me && (m.role !== 'company_owner' || isOwnerActor) && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" className="self-end sm:self-auto">
                      <MoreHorizontal className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem
                      onClick={() =>
                        setEditor({
                          mode: 'edit',
                          member: m,
                          role: m.role as TeamRole,
                          permissions: [...m.permissions],
                        })
                      }
                    >
                      <Pencil className="h-4 w-4 mr-2" /> Zmień uprawnienia
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      className="text-destructive"
                      onClick={() =>
                        act(() => call(`/api/team/members/${m.id}`, { method: 'DELETE' }), `Odebrano dostęp: ${m.name}`)
                      }
                    >
                      <Trash2 className="h-4 w-4 mr-2" /> Odbierz dostęp
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          ))}
        </CardContent>
      </Card>

      {data.canManage && data.invitations.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Mail className="h-5 w-5" /> Wysłane zaproszenia
            </CardTitle>
            <CardDescription>Czekają, aż osoba założy konto lub się zaloguje i przyjmie zaproszenie.</CardDescription>
          </CardHeader>
          <CardContent className="divide-y">
            {data.invitations.map(i => (
              <div key={i.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="font-medium">{i.email}</div>
                  <div className="text-xs text-muted-foreground">
                    {roleLabel(i.role)} · wysłane {fmt(i.created_at)}
                    {i.expired ? ' · wygasło' : i.expires_at ? ` · ważne do ${fmt(i.expires_at)}` : ''}
                  </div>
                </div>
                <div className="flex gap-2">
                  {i.link && !i.expired && (
                    <Button size="sm" variant="outline" onClick={() => copy(i.link!)}>
                      <Copy className="h-4 w-4 mr-1" /> Kopiuj link
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      act(() => call(`/api/team/invitations/${i.id}`, { method: 'DELETE' }), 'Anulowano zaproszenie')
                    }
                  >
                    Anuluj
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {!data.canManage && (
        <p className="text-sm text-muted-foreground">
          Zapraszać osoby i nadawać uprawnienia może właściciel albo administrator firmy.
        </p>
      )}

      {/* Zaproszenie / akceptacja prośby / zmiana uprawnień */}
      <Dialog open={!!editor} onOpenChange={o => !o && setEditor(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editor?.mode === 'invite'
                ? 'Zaproś osobę do firmy'
                : editor?.mode === 'approve'
                  ? `Akceptuj: ${editor.request.name || editor.request.email}`
                  : editor?.mode === 'edit'
                    ? `Uprawnienia: ${editor.member.name}`
                    : ''}
            </DialogTitle>
            <DialogDescription>
              {editor?.mode === 'invite'
                ? 'Wyślemy link z zaproszeniem. Osoba założy konto lub zaloguje się i od razu dostanie te uprawnienia.'
                : 'Wybierz rolę i zaznacz, co ta osoba może robić w firmie.'}
            </DialogDescription>
          </DialogHeader>

          {editor && (
            <div className="space-y-4">
              {editor.mode === 'invite' && (
                <div className="space-y-1.5">
                  <Label htmlFor="invite-email">Adres e-mail</Label>
                  <Input
                    id="invite-email"
                    type="email"
                    placeholder="jan.kowalski@firma.pl"
                    value={editor.email}
                    onChange={e => setEditor({ ...editor, email: e.target.value })}
                  />
                </div>
              )}
              <div className="space-y-1.5">
                <Label>Rola</Label>
                {editor.mode === 'edit' && editor.role === 'company_owner' && !isOwnerActor ? (
                  <p className="text-sm">{TEAM_ROLE_LABELS.company_owner}</p>
                ) : (
                  <Select
                    value={editor.role}
                    onValueChange={v => {
                      const role = v as TeamRole
                      setEditor({ ...editor, role, permissions: [...DEFAULT_PERMISSIONS[role]] })
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(isOwnerActor
                        ? (['company_owner', ...roleChoices] as TeamRole[])
                        : roleChoices
                      ).map(r => (
                        <SelectItem key={r} value={r}>
                          {TEAM_ROLE_LABELS[r]} · {TEAM_ROLE_HINTS[r]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>
              {editor.role === 'company_owner' ? (
                <p className="text-sm text-muted-foreground">Właściciel ma wszystkie uprawnienia.</p>
              ) : (
                <div className="space-y-2">
                  <Label>Co może robić</Label>
                  {permissionChoices.map(p => {
                    const checked = editor.permissions.includes(p.key)
                    return (
                      <label key={p.key} className="flex items-center gap-2 text-sm">
                        <Checkbox
                          checked={checked}
                          onCheckedChange={c =>
                            setEditor({
                              ...editor,
                              permissions: c
                                ? [...editor.permissions, p.key]
                                : editor.permissions.filter(x => x !== p.key),
                            })
                          }
                        />
                        {p.label}
                      </label>
                    )
                  })}
                  <p className="text-xs text-muted-foreground">Bez zaznaczeń osoba tylko przegląda dane firmy.</p>
                </div>
              )}
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setEditor(null)} disabled={busy}>
              Anuluj
            </Button>
            <Button onClick={saveEditor} disabled={busy || (editor?.mode === 'invite' && !editor.email.includes('@'))}>
              {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {editor?.mode === 'invite' ? 'Wyślij zaproszenie' : editor?.mode === 'approve' ? 'Dodaj do firmy' : 'Zapisz'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Numer WhatsApp konta */}
      <Dialog open={!!phoneEdit} onOpenChange={o => !o && setPhoneEdit(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Numer WhatsApp: {phoneEdit?.member.name}</DialogTitle>
            <DialogDescription>
              Z tego numeru osoba pisze do aplikacji przez WhatsApp. Wiadomości przypisujemy do jej konta i firmy. Jeden numer może
              mieć tylko jedno konto.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="member-phone">Numer telefonu</Label>
            <Input
              id="member-phone"
              type="tel"
              placeholder="+48 600 123 456"
              value={phoneEdit?.phone ?? ''}
              onChange={e => phoneEdit && setPhoneEdit({ ...phoneEdit, phone: e.target.value })}
            />
            <p className="text-xs text-muted-foreground">Puste pole usuwa numer.</p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPhoneEdit(null)} disabled={busy}>
              Anuluj
            </Button>
            <Button onClick={savePhone} disabled={busy}>
              {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Zapisz
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Link po utworzeniu zaproszenia */}
      <Dialog open={!!createdLink} onOpenChange={o => !o && setCreatedLink(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Zaproszenie gotowe</DialogTitle>
            <DialogDescription>
              {createdLink?.emailSent
                ? `Wysłaliśmy e-mail do ${createdLink.email}. Możesz też przekazać link samodzielnie.`
                : `Wyślij ten link do ${createdLink?.email} (np. SMS-em lub mailem). Jest ważny 14 dni.`}
            </DialogDescription>
          </DialogHeader>
          <div className="flex gap-2">
            <Input readOnly value={createdLink?.link ?? ''} onFocus={e => e.currentTarget.select()} />
            <Button variant="outline" onClick={() => createdLink && copy(createdLink.link)}>
              <Copy className="h-4 w-4" />
            </Button>
          </div>
          <DialogFooter>
            <Button onClick={() => setCreatedLink(null)}>Gotowe</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
