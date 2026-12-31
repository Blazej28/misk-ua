'use client'

import Link from 'next/link'
import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import {
  Briefcase,
  Check,
  Clock,
  Copy,
  Flag,
  Crown,
  Loader2,
  Mail,
  MessageCircle,
  MoreHorizontal,
  Pencil,
  Phone,
  ShieldCheck,
  ShieldQuestion,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { SupportAccessLog } from '@/components/team/support-access-log'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { SHARE_TEXTS as ST } from '@/lib/accountant-share-texts'
import { LoginHistory } from '@/components/team/login-history'
import { AccessHistory } from '@/components/team/access-history'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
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
  memberRoleLabel,
  accessLabel,
  AGENCY_ROLE_LABELS,
  type AgencyRole,
  MODULE_LEVEL_LABELS,
  PERSON_MODULES,
  effectiveModuleLevel,
  moduleTokens,
  type ModuleLevel,
  type Permission,
  type TeamRole,
} from '@/lib/team'
import { inviteWhatsAppUrl } from '@/lib/team-invite-text'
import type { ModuleFlags, ModuleKey } from '@/lib/modules'
import { isAccountantHiddenModule } from '@/lib/auth/accountant-hidden'
import { AccessMatrix, type MatrixMember } from '@/components/team/access-matrix'
import { MailAccessPicker, mailGrants, useTeamMailAccess, type MailPicks } from '@/components/team/mail-access'
import { TMT } from '@/lib/mail/team-access-texts'
import { CustomRoles, type CustomRoleView } from '@/components/team/custom-roles'
import { RolePicker } from '@/components/team/role-picker'
import { RT } from '@/lib/team-roles-texts'
import { roleTemplatesFor, templateIndustry, type RoleTemplate } from '@/lib/team-role-templates'
import { isCustomRoleBase } from '@/lib/team-roles'
import { MyAccess } from '@/components/team/my-access'
import { HrSplit } from '@/components/team/hr-split'
import { HR_SPLIT_TEXTS as HS } from '@/lib/hr-split-texts'
import { MATRIX_TEXTS, MODULES_EDITOR_TEXTS as MT } from '@/lib/team-access-texts'
import { useAppOptional } from '@/lib/context'
import { readViewMode, writeViewMode } from '@/lib/view-mode'
import { useAuth } from '@/lib/auth'
import { PendingPhoneNote, type PendingPhoneView } from '@/components/whatsapp/my-number-button'

interface Member {
  id: string
  user_id: string
  name: string
  email: string
  phone: string | null
  last_login_at: string | null
  role: string
  permissions: Permission[]
  /** Brygadzista albo rekruter w agencji pracy */
  agency?: { role: AgencyRole; projects: string[] } | null
  /** Poziomy modułów ustawione tej osobie osobno (brak wpisu = wg roli). */
  modules?: Partial<Record<ModuleKey, ModuleLevel>>
  is_me: boolean
  /** księgowa, której dostęp udostępniła główna księgowa (null = zaproszona przez właściciela) */
  shared_by_name?: string | null
  share_status?: 'pending' | 'confirmed' | null
  /** Własna rola firmy („Role w firmie”), null = uprawnienia ustawione ręcznie. */
  custom_role_id?: string | null
}
interface Invitation {
  id: string
  email: string
  role: string
  permissions?: string[]
  created_at: string
  expires_at: string | null
  expired: boolean
  link: string | null
  shared_by_name?: string | null
  /** Skrzynki e-mail, które osoba dostanie po przyjęciu zaproszenia. */
  mailboxes?: string[]
}
interface JoinRequest {
  id: string
  name: string
  email: string
  phone: string | null
  has_account: boolean
  message: string | null
  /** funkcja w firmie podana przez tę osobę (np. „Członek zarządu”) */
  position: string | null
  created_at: string
}
type KsefCheck =
  | { loading: true }
  | { loading?: false; error: string }
  | { loading?: false; available: false; reason: string }
  | {
      loading?: false
      available: true
      name: string
      personsInKsef: number
      matches: { name: string; id: string; exact: boolean; permissions: string[] }[]
    }
type Draft = { role: TeamRole; permissions: Permission[] }

const EMPLOYEE_NOTE =
  'Pracownik dodaje dokumenty i faktury kosztowe (zdjęcia, pliki) w „Moje dokumenty” i widzi tylko to, co sam dodał. Nie widzi faktur sprzedaży, wyciągów, podatków ani dokumentów innych osób.'
const CASHIER_LABEL = 'Kasjer: dodawanie raportów z kasy fiskalnej'
const CASHIER_NOTE =
  'Kasjer dodaje w „Moje dokumenty” raporty z kasy fiskalnej (zdjęcie albo wpis ręczny) i widzi tylko te, które sam dodał. Działa, gdy firma ma włączoną kasę fiskalną w Ustawieniach faktur.'
const WRITER_LABEL = 'Protokolant: sporządza protokoły odbioru robót'
const WRITER_NOTE =
  'Osoba sporządza protokoły odbioru robót tej firmy w „Moje protokoły” (przełącza się tam z menu) – resztę programu widzi według swojej roli. Protokoły czekają na zatwierdzenie w Protokołach odbioru robót.'
/** „Protokolant” dokłada albo zdejmuje „protocols”. */
const withWriter = (perms: Permission[], on: boolean): Permission[] =>
  on ? [...new Set<Permission>([...perms, 'protocols'])] : perms.filter(p => p !== 'protocols')
/** Pracownik ma zawsze „documents”; „Kasjer” dokłada „cash_reports”. */
const withCashier = (perms: Permission[], on: boolean): Permission[] =>
  on ? [...new Set<Permission>([...perms, 'documents', 'cash_reports'])] : perms.filter(p => p !== 'cash_reports')
interface TeamData {
  company: { id: string; name: string; nip: string | null }
  canManage: boolean
  /** Główna księgowa: zarządza tylko dostępem księgowych. */
  chiefOnly?: boolean
  isSuperAdmin: boolean
  myRole: string | null
  /** Ta osoba (Właściciel / Administrator) jest też księgową tej firmy. */
  meAccountant?: boolean
  members: Member[]
  /** Moduły włączone w firmie (do okna „Moduły” i zestawienia). */
  companyModules?: ModuleFlags
  invitations: Invitation[]
  requests: JoinRequest[]
  /** Własne role firmy z liczbą osób. */
  customRoles?: CustomRoleView[]
  industry?: string | null
}

type Levels = Partial<Record<ModuleKey, ModuleLevel>>
type Editor =
  | {
      mode: 'invite'
      email: string
      role: TeamRole
      permissions: Permission[]
      modules?: Levels
      accountant?: boolean
      customRoleId?: string | null
      /** Wybrane gotowe stanowisko (szablon) – przy zapisie staje się rolą firmy. */
      template?: RoleTemplate | null
    }
  | {
      mode: 'edit'
      member: Member
      role: TeamRole
      permissions: Permission[]
      modules?: Levels
      customRoleId?: string | null
      template?: RoleTemplate | null
    }

/** Uprawnienia i poziomy modułów w jednej liście (tak zapisuje je serwer). */
const accessList = (permissions: Permission[], modules?: Levels) => [...permissions, ...moduleTokens(modules ?? {})]

const fmt = (s: string) => new Date(s).toLocaleDateString(APP_LOCALE)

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
 * Używane na stronie „Dostępy firmy” oraz w panelu superadmina.
 */
export function TeamManager({ companyId }: { companyId: string }) {
  const { currentUser, refreshUser } = useAuth()
  const [data, setData] = useState<TeamData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [editor, setEditor] = useState<Editor | null>(null)
  const [busy, setBusy] = useState(false)
  const [createdLink, setCreatedLink] = useState<{ link: string; email: string; emailSent: boolean } | null>(null)
  const [phoneEdit, setPhoneEdit] = useState<{
    member: Member
    phone: string
    pending?: PendingPhoneView | null
  } | null>(null)
  // Oczekujące osoby: wybrana rola i zaznaczone uprawnienia (przed „Zatwierdź”)
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [pendingBusy, setPendingBusy] = useState<string | null>(null)
  const [abuse, setAbuse] = useState<{ request: JoinRequest; note: string } | null>(null)
  // „Sprawdź w KSeF” przy prośbie: czy ta osoba ma uprawnienia w KSeF tej firmy
  const [ksefChecks, setKsefChecks] = useState<Record<string, KsefCheck>>({})
  // Zakładki: „Osoby i uprawnienia” i osobno „Księgowe” (?tab=ksiegowe otwiera księgowe, np. z powiadomienia)
  // ?tab=kadry: „Kadry i księgowość” (kadrowa z innego biura, kto co widzi)
  const [tab, setTab] = useState<'people' | 'accountants' | 'hr'>('people')
  const [forbidden, setForbidden] = useState(false)
  const activeCompany = useAppOptional()?.activeCompany ?? null
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get('tab')
    if (t === 'ksiegowe') setTab('accountants')
    else if (t === 'kadry') setTab('hr')
  }, [])

  const checkKsef = async (r: JoinRequest) => {
    setKsefChecks(prev => ({ ...prev, [r.id]: { loading: true } }))
    try {
      const res = await call(`/api/team/requests/${r.id}/ksef`)
      setKsefChecks(prev => ({ ...prev, [r.id]: res as KsefCheck }))
    } catch (e) {
      setKsefChecks(prev => ({ ...prev, [r.id]: { error: e instanceof Error ? e.message : 'Nie udało się' } }))
    }
  }

  const savePhone = async () => {
    if (!phoneEdit) return
    setBusy(true)
    try {
      const res = (await call(`/api/team/members/${phoneEdit.member.id}/phone`, {
        method: 'PUT',
        body: JSON.stringify({ phone: phoneEdit.phone }),
      })) as { pending?: PendingPhoneView | null }
      // Numer czeka na potwierdzenie kodem z telefonu tej osoby – okno zostaje otwarte z instrukcją
      if (res?.pending) {
        setPhoneEdit({ ...phoneEdit, pending: res.pending })
        return
      }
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
      setForbidden(e instanceof Error && /tylko dla właściciela i administratora/.test(e.message))
    }
  }, [companyId])

  useEffect(() => {
    setData(null)
    load()
  }, [load])

  // Ta osoba ma tu rolę Księgowa (dodaną teraz albo wcześniej, np. najpierw była klientem), a przełącznik
  // trybów jeszcze o tym nie wie: odświeżamy sesję, żeby od razu pokazał „Tryb księgowej”. Bieżący tryb zostaje.
  const meAccountant = !!data?.meAccountant
  useEffect(() => {
    if (!meAccountant || !currentUser || currentUser.company_accountant) return
    if (!readViewMode()) writeViewMode('client')
    refreshUser()
  }, [meAccountant, currentUser, refreshUser])

  const strong = !!data && (data.isSuperAdmin || data.myRole === 'company_owner' || data.myRole === 'company_admin')
  const isOwnerActor = !!data && (data.isSuperAdmin || data.myRole === 'company_owner')
  // Skrzynki e-mail (Poczta): kto je widzi, i zmiany wybrane w otwartym oknie
  const mail = useTeamMailAccess(companyId, !!data?.canManage, isOwnerActor)
  const [mailPicks, setMailPicks] = useState<MailPicks>({})
  const editorOpen = !!editor
  useEffect(() => {
    if (!editorOpen) setMailPicks({})
  }, [editorOpen])
  // Gotowe stanowiska dla branży firmy (te, których firma jeszcze nie ma jako własnej roli)
  const pickTemplates = data
    ? roleTemplatesFor(templateIndustry(data.industry), { agency: !!data.companyModules?.work_agency }).filter(
        t => !data.customRoles?.some(c => c.name.trim().toLowerCase() === t.name.toLowerCase()),
      )
    : []

  /** Gotowe stanowisko wybrane w oknie: zapisujemy je jako rolę firmy (z uprawnieniami z okna) i zwracamy jej id. */
  const templateRoleId = async (ed: Editor): Promise<string | null> => {
    if (ed.customRoleId || !ed.template || !isCustomRoleBase(ed.role)) return ed.customRoleId ?? null
    const existing = data?.customRoles?.find(c => c.name.trim().toLowerCase() === ed.template!.name.toLowerCase())
    if (existing) return existing.id
    const res = await call('/api/team/roles', {
      method: 'POST',
      body: JSON.stringify({
        companyId,
        name: ed.template.name,
        description: ed.template.description,
        base_role: ed.role,
        access: accessList(ed.permissions, ed.role === 'employee' ? {} : ed.modules),
      }),
    })
    return typeof res.id === 'string' ? res.id : null
  }

  const saveEditor = async () => {
    if (!editor) return
    setBusy(true)
    try {
      const customRoleId = await templateRoleId(editor)
      if (editor.mode === 'invite') {
        const res = await call('/api/team/invitations', {
          method: 'POST',
          body: JSON.stringify({
            companyId,
            email: editor.email,
            role: editor.role,
            permissions: accessList(editor.permissions, editor.modules),
            custom_role_id: customRoleId,
            mailboxes: mailGrants(mailPicks),
          }),
        })
        if (res.selfAccountant) selfAccountantToast(res.already)
        else setCreatedLink({ link: res.link, email: editor.email, emailSent: res.emailSent })
      } else {
        await call(`/api/team/members/${editor.member.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            role: editor.role,
            permissions: accessList(editor.permissions, editor.modules),
            custom_role_id: customRoleId,
          }),
        })
        // Uprawnienia są już zapisane: błąd skrzynek zgłaszamy osobno, żeby nie wyglądał na brak zapisu całości
        const mailError = await mail.save(editor.member.user_id, mailPicks).then(
          () => null,
          (e: Error) => e.message,
        )
        if (mailError) toast.error(TMT.savedWithError(mailError))
        else toast.success('Zapisano uprawnienia')
      }
      setEditor(null)
      await load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Nie udało się')
    } finally {
      setBusy(false)
    }
  }

  // Tryb księgowej pojawia się w przełączniku po odświeżeniu sesji, więc przejście przeładowuje stronę
  const openAccountantMode = () => {
    writeViewMode('accountant')
    window.location.assign('/')
  }
  const selfAccountantToast = (already?: boolean) =>
    toast.success(already ? 'Już jesteś księgową tej firmy' : 'Jesteś teraz także księgową tej firmy', {
      description:
        'Firma jest w Trybie księgowej. Przełączasz się strzałkami przy polu „Panel klienta” / „Panel księgowej” na górze menu bocznego.',
      duration: 12000,
      action: { label: 'Otwórz Tryb księgowej', onClick: openAccountantMode },
    })
  const becomeAccountant = async () => {
    setBusy(true)
    try {
      const res = await call('/api/team/self-accountant', { method: 'POST', body: JSON.stringify({ companyId }) })
      selfAccountantToast(res.already)
      await load() // meAccountant → odświeżenie sesji i przełącznik trybów (efekt wyżej)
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

  const draftOf = (r: JoinRequest): Draft =>
    drafts[r.id] ??
    (data?.chiefOnly
      ? { role: 'accountant', permissions: [...DEFAULT_PERMISSIONS.accountant] }
      : { role: 'viewer', permissions: [...DEFAULT_PERMISSIONS.viewer] })
  const setDraft = (r: JoinRequest, d: Draft) => setDrafts(prev => ({ ...prev, [r.id]: d }))

  const decide = async (r: JoinRequest, action: 'approve' | 'reject' | 'report', note?: string) => {
    setPendingBusy(r.id)
    try {
      const d = draftOf(r)
      const res = await call(`/api/team/requests/${r.id}`, {
        method: 'POST',
        body: JSON.stringify(
          action === 'approve' ? { action, role: d.role, permissions: d.permissions } : { action, note },
        ),
      })
      const who = r.name || r.email
      if (action === 'approve') {
        toast.success(
          res.alreadyMember
            ? `${who} ma już dostęp do tej firmy.`
            : `Zatwierdzono: ${who}.` +
                (res.emailSent
                  ? ` Wysłaliśmy link na e-mail ${r.email} – dostęp zacznie działać po jego kliknięciu.`
                  : ' Nie udało się wysłać e-maila – link znajdziesz w zaproszeniach oczekujących, przekaż go tej osobie.'),
        )
      } else if (action === 'report') {
        toast.success(`Zgłoszono nadużycie i usunięto z listy: ${who}`)
        setAbuse(null)
      } else {
        const sent = [res.emailSent && 'e-mail', res.whatsappSent && 'WhatsApp'].filter(Boolean).join(' i ')
        toast.success(`Odrzucono: ${who}.` + (sent ? ` Wysłaliśmy ${sent}, że nie przyznano dostępu.` : ''))
      }
      setDrafts(prev => {
        const n = { ...prev }
        delete n[r.id]
        return n
      })
      await load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Nie udało się')
    } finally {
      setPendingBusy(null)
    }
  }

  if (error) {
    // Osoba bez prawa zarządzania zespołem widzi swoje dostępy („Moje dostępy”)
    if (forbidden)
      return <MyAccess companyId={companyId} companyName={activeCompany?.id === companyId ? activeCompany.name : ''} />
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

  const roleChoices: TeamRole[] = data.chiefOnly
    ? ['accountant']
    : (ASSIGNABLE_ROLES as readonly TeamRole[]).filter(
        r => (strong || r !== 'company_admin') && !(editor?.mode === 'invite' && r === 'accountant'),
      )
  // Główna księgowa (chiefOnly) zarządza tylko księgowymi: od razu zakładka „Księgowe”
  const accTab = tab === 'accountants' || !!data.chiefOnly
  const hrTab = tab === 'hr' && !data.chiefOnly
  const peopleTab = !accTab && !hrTab
  const isAcc = (role: string) => role === 'accountant'
  // Zakładka „Kadry i księgowość”: osoby z rolą Kadry (one są też w „Osoby i uprawnienia”)
  const visibleMembers = data.members.filter(m => (hrTab ? m.role === 'hr' : isAcc(m.role) === accTab))
  const visibleInvitations = data.invitations.filter(i => (hrTab ? i.role === 'hr' : isAcc(i.role) === accTab))
  const permissionChoices = PERMISSIONS.filter(p => strong || p.key !== 'team')
  // „Główna księgowa” tylko przy roli Księgowa
  // Księgowa: bez „Pracowników na budowach” (narzędzie właściciela, nie da się go jej nadać)
  const permsFor = (role: string) =>
    permissionChoices.filter(
      p =>
        (p.key !== 'chief_accountant' || role === 'accountant') && (p.key !== 'site_workers' || role !== 'accountant'),
    )

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex flex-col gap-3 space-y-0 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
          <div>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Users className="h-5 w-5" /> {accTab ? ST.tabAccountants : hrTab ? HS.listTitle : 'Osoby z dostępem'} (
              {visibleMembers.length})
              {data.canManage && peopleTab && data.requests.length > 0 && (
                <span className="text-sm font-normal text-amber-700">
                  · {data.requests.length} czeka na zatwierdzenie
                </span>
              )}
            </CardTitle>
            <CardDescription>{data.company.name}</CardDescription>
          </div>
          {data.canManage && (
            <div className="flex flex-wrap gap-2 sm:justify-end">
              {/* Firma rozliczana samodzielnie: Właściciel / Administrator jest też jej księgową (to samo konto) */}
              {accTab &&
                (data.isSuperAdmin || data.myRole === 'company_owner' || data.myRole === 'company_admin') &&
                !data.meAccountant && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={becomeAccountant}
                    title="Sam prowadzisz księgowość tej firmy? Dostaniesz też rolę Księgowa i przełączysz się do Trybu księgowej bez drugiego konta."
                  >
                    <Briefcase className="h-4 w-4 mr-2" /> Zostań księgową tej firmy
                  </Button>
                )}
              {accTab ? (
                <Button
                  size="sm"
                  data-tour="team-invite"
                  onClick={() =>
                    setEditor({
                      mode: 'invite',
                      email: '',
                      role: 'accountant',
                      permissions: [...DEFAULT_PERMISSIONS.accountant],
                      accountant: true,
                    })
                  }
                >
                  <UserPlus className="h-4 w-4 mr-2" /> {ST.inviteAccountant}
                </Button>
              ) : hrTab ? (
                <Button
                  size="sm"
                  data-tour="team-invite"
                  onClick={() =>
                    setEditor({
                      mode: 'invite',
                      email: '',
                      role: 'hr',
                      permissions: [...DEFAULT_PERMISSIONS.hr],
                    })
                  }
                >
                  <UserPlus className="h-4 w-4 mr-2" /> {HS.invite}
                </Button>
              ) : (
                <Button
                  size="sm"
                  data-tour="team-invite"
                  onClick={() =>
                    setEditor({
                      mode: 'invite',
                      email: '',
                      role: 'viewer',
                      permissions: [...DEFAULT_PERMISSIONS.viewer],
                    })
                  }
                >
                  <UserPlus className="h-4 w-4 mr-2" /> Zaproś osobę
                </Button>
              )}
            </div>
          )}
        </CardHeader>
        {data.canManage && !data.chiefOnly && (
          <div className="px-6 pb-2">
            <Tabs value={tab} onValueChange={v => setTab(v as 'people' | 'accountants' | 'hr')}>
              <TabsList>
                <TabsTrigger value="people">{ST.tabPeople}</TabsTrigger>
                <TabsTrigger value="accountants">
                  {ST.tabAccountants}
                  {data.members.some(m => m.share_status === 'pending') && (
                    <span className="ml-1.5 inline-block h-2 w-2 rounded-full bg-amber-500" aria-hidden />
                  )}
                </TabsTrigger>
                <TabsTrigger value="hr">{HS.tab}</TabsTrigger>
              </TabsList>
            </Tabs>
          </div>
        )}
        <CardContent className="divide-y">
          {accTab && visibleMembers.length === 0 && (
            <p className="py-3 text-sm text-muted-foreground">{ST.accountantsEmpty}</p>
          )}
          {hrTab && visibleMembers.length === 0 && <p className="py-3 text-sm text-muted-foreground">{HS.listEmpty}</p>}
          {data.canManage &&
            peopleTab &&
            data.requests.map(r => {
              const d = draftOf(r)
              const busyRow = pendingBusy === r.id
              return (
                <div
                  key={`req-${r.id}`}
                  className="-mx-3 flex flex-col gap-2 rounded-lg bg-amber-50/70 px-3 py-3 dark:bg-amber-950/20"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{r.name || r.email}</span>
                    <Badge variant="outline" className="gap-1 border-amber-400 text-amber-800 dark:text-amber-300">
                      <Clock className="h-3 w-3" /> Czeka na zatwierdzenie
                    </Badge>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {r.email} · prośba z {fmt(r.created_at)}
                    {r.has_account ? '' : ' · nie ma jeszcze konta'}
                  </div>
                  <div className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                    <Phone className="h-3 w-3" />
                    {r.phone ? `WhatsApp: ${r.phone}` : 'brak numeru WhatsApp'}
                  </div>
                  {r.position && (
                    <div className="text-sm">
                      <span className="text-muted-foreground">Podaje się jako:</span>{' '}
                      <span className="font-medium">{r.position}</span>
                      <span className="text-xs text-muted-foreground"> (wpisane przez tę osobę, niesprawdzone)</span>
                    </div>
                  )}
                  {r.message && <div className="text-sm italic text-muted-foreground">„{r.message}”</div>}
                  <KsefCheckBox check={ksefChecks[r.id]} onCheck={() => checkKsef(r)} />
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-muted-foreground">Rola:</span>
                    <Select
                      value={d.role}
                      onValueChange={v => {
                        const role = v as TeamRole
                        setDraft(r, { role, permissions: [...DEFAULT_PERMISSIONS[role]] })
                      }}
                    >
                      <SelectTrigger className="h-8 w-auto min-w-[160px] text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {(isOwnerActor ? (['company_owner', ...roleChoices] as TeamRole[]) : roleChoices).map(role => (
                          <SelectItem key={role} value={role}>
                            {TEAM_ROLE_LABELS[role]} · {TEAM_ROLE_HINTS[role]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  {d.role === 'company_owner' ? (
                    <p className="text-xs text-muted-foreground">Właściciel ma wszystkie uprawnienia.</p>
                  ) : d.role === 'employee' ? (
                    <div className="space-y-1">
                      <p className="text-xs text-muted-foreground">{EMPLOYEE_NOTE}</p>
                      <label className="flex items-center gap-2 text-xs">
                        <Checkbox
                          checked={d.permissions.includes('cash_reports')}
                          onCheckedChange={c =>
                            setDraft(r, { ...d, permissions: withCashier(d.permissions, c === true) })
                          }
                        />
                        {CASHIER_LABEL}
                      </label>
                      <label className="flex items-center gap-2 text-xs">
                        <Checkbox
                          checked={d.permissions.includes('protocols')}
                          onCheckedChange={c =>
                            setDraft(r, { ...d, permissions: withWriter(d.permissions, c === true) })
                          }
                        />
                        {WRITER_LABEL}
                      </label>
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-1" aria-label="Zaznacz dostępy">
                      {permsFor(d.role).map(p => {
                        const on = d.permissions.includes(p.key)
                        return (
                          <button
                            key={p.key}
                            type="button"
                            aria-pressed={on}
                            onClick={() =>
                              setDraft(r, {
                                ...d,
                                permissions: on ? d.permissions.filter(x => x !== p.key) : [...d.permissions, p.key],
                              })
                            }
                            className={
                              'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] transition-colors ' +
                              (on
                                ? 'border-primary bg-primary text-primary-foreground'
                                : 'border-dashed bg-background text-muted-foreground hover:border-foreground/40 hover:text-foreground')
                            }
                          >
                            {on && <Check className="h-3 w-3" />}
                            {p.label}
                          </button>
                        )
                      })}
                    </div>
                  )}
                  <p className="text-xs text-muted-foreground">
                    Kliknij dostępy, które ma mieć ta osoba. Bez zaznaczeń tylko przegląda dane firmy.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" disabled={busyRow} onClick={() => decide(r, 'approve')}>
                      {busyRow ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Check className="h-4 w-4 mr-1" />}
                      Zatwierdź
                    </Button>
                    <Button size="sm" variant="outline" disabled={busyRow} onClick={() => decide(r, 'reject')}>
                      <X className="h-4 w-4 mr-1" /> Odrzuć
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-destructive hover:text-destructive"
                      disabled={busyRow}
                      onClick={() => setAbuse({ request: r, note: '' })}
                    >
                      <Flag className="h-4 w-4 mr-1" /> Zgłoś nadużycie
                    </Button>
                  </div>
                </div>
              )
            })}
          {visibleMembers.map(m => (
            <div key={m.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{m.name}</span>
                  {m.is_me && <span className="text-xs text-muted-foreground">(Ty)</span>}
                  <Badge variant="secondary" className="gap-1">
                    {m.role === 'company_owner' ? <Crown className="h-3 w-3" /> : <ShieldCheck className="h-3 w-3" />}
                    {(m.custom_role_id && data.customRoles?.find(c => c.id === m.custom_role_id)?.name) ||
                      (m.agency ? AGENCY_ROLE_LABELS[m.agency.role] : memberRoleLabel(m.role, m.permissions))}
                  </Badge>
                  {isAcc(m.role) && !m.shared_by_name && !m.is_me && (
                    <Badge variant="outline" className="text-[11px] font-normal">
                      {ST.leadBadge}
                    </Badge>
                  )}
                  {m.shared_by_name && (
                    <>
                      <span className="text-xs text-muted-foreground">{ST.sharedBy(m.shared_by_name)}</span>
                      {m.share_status === 'confirmed' ? (
                        <Badge variant="secondary" className="gap-1 text-[11px]">
                          <Check className="h-3 w-3" /> {ST.ownerConfirmedBadge}
                        </Badge>
                      ) : (
                        <Badge
                          variant="outline"
                          className="gap-1 border-amber-400 text-[11px] text-amber-800 dark:text-amber-300"
                        >
                          <Clock className="h-3 w-3" /> {ST.ownerPendingBadge}
                        </Badge>
                      )}
                    </>
                  )}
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
                    <span className="text-xs text-muted-foreground">
                      {m.agency ? 'tylko Agencja pracy' : 'tylko podgląd'}
                    </span>
                  ) : (
                    m.permissions.map(p => (
                      <Badge key={p} variant="outline" className="text-[11px] font-normal">
                        {PERMISSIONS.find(x => x.key === p)?.label ?? p}
                      </Badge>
                    ))
                  )}
                  {Object.entries(m.modules ?? {}).map(([k, l]) => (
                    <Badge
                      key={k}
                      variant="outline"
                      className={`text-[11px] font-normal ${l === 'none' ? 'border-rose-300 text-rose-700 dark:text-rose-300' : l === 'view' ? 'border-sky-300 text-sky-700 dark:text-sky-300' : 'border-emerald-300 text-emerald-700 dark:text-emerald-300'}`}
                    >
                      {PERSON_MODULES.find(x => x.key === k)?.label ?? k}:{' '}
                      {MODULE_LEVEL_LABELS[l as ModuleLevel].toLowerCase()}
                    </Badge>
                  ))}
                </div>
              </div>
              {data.canManage &&
                m.is_me &&
                m.role === 'accountant' &&
                (data.isSuperAdmin || data.myRole !== 'accountant') && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button aria-label="Więcej opcji" variant="ghost" size="icon" className="self-end sm:self-auto">
                        <MoreHorizontal className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={openAccountantMode}>
                        <Briefcase className="h-4 w-4 mr-2" /> Otwórz Tryb księgowej
                      </DropdownMenuItem>
                      {/* Właściciel ustawia uprawnienia i moduły swojej roli Księgowa (rola Właściciela zostaje pełna) */}
                      {isOwnerActor && (
                        <DropdownMenuItem
                          onClick={() =>
                            setEditor({
                              mode: 'edit',
                              member: m,
                              role: m.role as TeamRole,
                              permissions: [...m.permissions],
                              modules: { ...(m.modules ?? {}) },
                              customRoleId: m.custom_role_id ?? null,
                            })
                          }
                        >
                          <Pencil className="h-4 w-4 mr-2" /> Zmień uprawnienia
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        className="text-destructive"
                        onClick={() =>
                          act(
                            () =>
                              call('/api/team/self-accountant', {
                                method: 'DELETE',
                                body: JSON.stringify({ companyId }),
                              }).then(() => refreshUser()),
                            'Nie jesteś już księgową tej firmy (rola właściciela zostaje)',
                          )
                        }
                      >
                        <Trash2 className="h-4 w-4 mr-2" /> Przestań być księgową
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              {data.canManage && !data.chiefOnly && !m.is_me && m.shared_by_name && (
                <div className="flex flex-wrap gap-2 self-end sm:self-auto">
                  {m.share_status !== 'confirmed' && (
                    <Button
                      size="sm"
                      onClick={() =>
                        act(() => call(`/api/team/members/${m.id}/share`, { method: 'POST' }), ST.confirmed)
                      }
                    >
                      <Check className="h-4 w-4 mr-1" /> {ST.confirm}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      act(() => call(`/api/team/members/${m.id}`, { method: 'DELETE' }), `${ST.revoked}: ${m.name}`)
                    }
                  >
                    <X className="h-4 w-4 mr-1" /> {ST.revokeOwner}
                  </Button>
                </div>
              )}
              {data.canManage &&
                !m.is_me &&
                (m.role !== 'company_owner' || isOwnerActor) &&
                (!data.chiefOnly || m.role === 'accountant') && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button aria-label="Więcej opcji" variant="ghost" size="icon" className="self-end sm:self-auto">
                        <MoreHorizontal className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {m.agency ? (
                        <DropdownMenuItem asChild>
                          <Link href="/agencja-pracy?tab=zespol">
                            <Pencil className="h-4 w-4 mr-2" /> Zmień w Agencji pracy
                          </Link>
                        </DropdownMenuItem>
                      ) : (
                        <DropdownMenuItem
                          onClick={() =>
                            setEditor({
                              mode: 'edit',
                              member: m,
                              role: m.role as TeamRole,
                              permissions: [...m.permissions],
                              modules: { ...(m.modules ?? {}) },
                              customRoleId: m.custom_role_id ?? null,
                            })
                          }
                        >
                          <Pencil className="h-4 w-4 mr-2" /> Zmień uprawnienia
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        className="text-destructive"
                        onClick={() =>
                          act(
                            () => call(`/api/team/members/${m.id}`, { method: 'DELETE' }),
                            `Odebrano dostęp: ${m.name}`,
                          )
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

      {data.canManage && hrTab && (
        <HrSplit
          members={data.members}
          // Jak w zestawieniu dostępów: własne role zmienia tylko Właściciel, wiersza Właściciela tu nie ma
          canEdit={m => (m.is_me ? isOwnerActor : true)}
          onSave={async (m, permissions) => {
            try {
              await call(`/api/team/members/${m.id}`, {
                method: 'PATCH',
                body: JSON.stringify({ role: m.role, permissions: accessList(permissions, m.modules) }),
              })
              toast.success(HS.saved(m.name))
            } catch (e) {
              toast.error(e instanceof Error ? e.message : 'Nie udało się')
            }
            await load()
          }}
        />
      )}

      {data.canManage && !data.chiefOnly && peopleTab && data.members.length > 0 && (
        <AccessMatrix
          members={data.members as MatrixMember[]}
          mail={mail}
          companyModules={data.companyModules ?? null}
          // Własna kolumna: Właściciel może ustawiać swoje dodatkowe role (np. Księgowa); wiersz Właściciela zawsze pełny
          canEdit={m =>
            m.is_me ? isOwnerActor && m.role !== 'company_owner' : m.role !== 'company_owner' || isOwnerActor
          }
          onSave={async (m, permissions, modules) => {
            await call(`/api/team/members/${m.id}`, {
              method: 'PATCH',
              body: JSON.stringify({ role: m.role, permissions: accessList(permissions, modules) }),
            })
            toast.success(MATRIX_TEXTS.saved(m.name))
            await load()
          }}
        />
      )}

      {data.canManage && accTab && data.members.some(m => isAcc(m.role)) && (
        <p className="-mt-3 text-xs text-muted-foreground">{ST.cascadeNote}</p>
      )}

      {data.canManage && visibleInvitations.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Mail className="h-5 w-5" /> Wysłane zaproszenia
            </CardTitle>
            <CardDescription>Czekają, aż osoba założy konto lub się zaloguje i przyjmie zaproszenie.</CardDescription>
          </CardHeader>
          <CardContent className="divide-y">
            {visibleInvitations.map(i => (
              <div key={i.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="font-medium">{i.email}</div>
                  <div className="text-xs text-muted-foreground">
                    {accessLabel(i.role, i.permissions)} · wysłane {fmt(i.created_at)}
                    {i.expired ? ' · wygasło' : i.expires_at ? ` · ważne do ${fmt(i.expires_at)}` : ''}
                    {i.shared_by_name ? ` · ${ST.sharedBy(i.shared_by_name)}` : ''}
                    {i.mailboxes?.length ? ` · ${TMT.inviteMailboxes}: ${i.mailboxes.join(', ')}` : ''}
                  </div>
                </div>
                <div className="flex gap-2">
                  {i.link && !i.expired && (
                    <>
                      <Button size="sm" variant="outline" asChild>
                        <a
                          href={inviteWhatsAppUrl({
                            who: data.company.name,
                            role: accessLabel(i.role, i.permissions),
                            email: i.email,
                            link: i.link,
                          })}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <MessageCircle className="h-4 w-4 mr-1" /> WhatsApp
                        </a>
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => copy(i.link!)}>
                        <Copy className="h-4 w-4 mr-1" /> Kopiuj link
                      </Button>
                    </>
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

      {data.canManage && strong && !(data as { chiefOnly?: boolean }).chiefOnly && (
        <CustomRoles
          companyId={companyId}
          roles={data.customRoles ?? []}
          memberRoles={data.members.filter(m => !m.custom_role_id).map(m => m.role)}
          companyModules={data.companyModules ?? null}
          industry={data.industry ?? null}
          isOwnerActor={isOwnerActor}
          canGrantTeam={strong}
          onChanged={load}
        />
      )}

      {data.canManage && !data.chiefOnly && <AccessHistory companyId={companyId} />}
      {data.canManage && !data.chiefOnly && <LoginHistory companyId={companyId} />}

      {data.canManage && <SupportAccessLog companyId={companyId} />}

      {!data.canManage && (
        <p className="text-sm text-muted-foreground">
          Zapraszać osoby i nadawać uprawnienia może właściciel albo administrator firmy.
        </p>
      )}

      {/* Zaproszenie / zmiana uprawnień */}
      <Dialog open={!!editor} onOpenChange={o => !o && setEditor(null)}>
        <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editor?.mode === 'invite' && editor.accountant
                ? ST.inviteAccountantTitle
                : editor?.mode === 'invite'
                  ? 'Zaproś osobę do firmy'
                  : editor?.mode === 'edit'
                    ? `Uprawnienia: ${editor.member.name}`
                    : ''}
            </DialogTitle>
            <DialogDescription>
              {editor?.mode === 'invite' && editor.accountant
                ? ST.inviteAccountantDesc
                : editor?.mode === 'invite'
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
              {editor.mode === 'invite' && editor.accountant ? null : (editor.mode === 'edit' && editor.member.is_me) ||
                (editor.mode === 'edit' && editor.role === 'company_owner' && !isOwnerActor) ? (
                // Własna dodatkowa rola (np. Księgowa): tylko uprawnienia i moduły, bez zmiany roli
                <div className="space-y-1.5">
                  <Label>{RT.pick}</Label>
                  <p className="text-sm">{TEAM_ROLE_LABELS[editor.role]}</p>
                </div>
              ) : (
                <RolePicker
                  value={editor}
                  roles={isOwnerActor ? ['company_owner', ...roleChoices] : roleChoices}
                  customRoles={(data.chiefOnly ? [] : (data.customRoles ?? [])).filter(
                    c => isOwnerActor || c.base_role !== 'company_admin' || c.id === editor.customRoleId,
                  )}
                  templates={strong ? pickTemplates : []}
                  onPick={pick => setEditor({ ...editor, ...pick })}
                />
              )}
              {editor.template && !editor.customRoleId && (
                <p className="text-xs text-muted-foreground">{RT.pickTemplateNote(editor.template.name)}</p>
              )}
              {editor.customRoleId ? (
                <div className="space-y-2 rounded-md bg-muted/50 p-2 text-sm text-muted-foreground">
                  <p>{RT.pickedNote(data.customRoles?.find(c => c.id === editor.customRoleId)?.name ?? '')}</p>
                  {/* Rola bazowa i zestaw zostają, tylko odpięte od roli firmy – do poprawienia niżej */}
                  <Button size="sm" variant="outline" onClick={() => setEditor({ ...editor, customRoleId: null })}>
                    {RT.pickDetach}
                  </Button>
                </div>
              ) : editor.role === 'company_owner' ? (
                <p className="text-sm text-muted-foreground">Właściciel ma wszystkie uprawnienia.</p>
              ) : editor.role === 'employee' ? (
                <div className="space-y-2">
                  <p className="text-sm text-muted-foreground">{EMPLOYEE_NOTE}</p>
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={editor.permissions.includes('cash_reports')}
                      onCheckedChange={c =>
                        setEditor({ ...editor, permissions: withCashier(editor.permissions, c === true) })
                      }
                    />
                    {CASHIER_LABEL}
                  </label>
                  <p className="text-xs text-muted-foreground">{CASHIER_NOTE}</p>
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={editor.permissions.includes('protocols')}
                      onCheckedChange={c =>
                        setEditor({ ...editor, permissions: withWriter(editor.permissions, c === true) })
                      }
                    />
                    {WRITER_LABEL}
                  </label>
                  <p className="text-xs text-muted-foreground">{WRITER_NOTE}</p>
                </div>
              ) : (
                <div className="space-y-2">
                  <Label>Co może robić</Label>
                  {permsFor(editor.role).map(p => {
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
                  {/* Moduły dla tej osoby osobno: Wg roli / Pełny dostęp / Tylko podgląd / Brak dostępu */}
                  <div className="space-y-1.5 pt-3">
                    <Label>{MT.title}</Label>
                    <p className="text-xs text-muted-foreground">{MT.hint}</p>
                    <div className="divide-y rounded-md border">
                      {PERSON_MODULES.filter(m => !data.companyModules || data.companyModules[m.key]).map(mod => {
                        const hidden = editor.role === 'accountant' && isAccountantHiddenModule(mod.key)
                        const levels = editor.modules ?? {}
                        const byRole = effectiveModuleLevel(editor.role, editor.permissions, {}, mod.key)
                        return (
                          <div key={mod.key} className="flex items-center justify-between gap-2 px-2 py-1">
                            <span className="text-xs">{mod.label}</span>
                            {hidden ? (
                              <span className="text-[11px] text-muted-foreground">{MT.accountantHidden}</span>
                            ) : (
                              <Select
                                value={levels[mod.key] ?? 'role'}
                                onValueChange={v => {
                                  const next = { ...levels }
                                  if (v === 'role') delete next[mod.key]
                                  else next[mod.key] = v as ModuleLevel
                                  setEditor({ ...editor, modules: next })
                                }}
                              >
                                <SelectTrigger className="h-7 w-[170px] text-xs">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="role">
                                    {MODULE_LEVEL_LABELS.role} ({MT.roleNow}:{' '}
                                    {MODULE_LEVEL_LABELS[byRole].toLowerCase()})
                                  </SelectItem>
                                  {mod.levels.map(l => (
                                    <SelectItem key={l} value={l}>
                                      {MODULE_LEVEL_LABELS[l]}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  </div>
                </div>
              )}
              {/* Skrzynki e-mail bez podawania hasła (w zaproszeniu i przy zmianie uprawnień) */}
              {!(editor.mode === 'edit' && editor.member.is_me) && (
                <MailAccessPicker
                  mail={mail}
                  userId={editor.mode === 'edit' ? editor.member.user_id : null}
                  picks={mailPicks}
                  onChange={setMailPicks}
                />
              )}
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setEditor(null)} disabled={busy}>
              Anuluj
            </Button>
            <Button onClick={saveEditor} disabled={busy || (editor?.mode === 'invite' && !editor.email.includes('@'))}>
              {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {editor?.mode === 'invite' ? 'Wyślij zaproszenie' : 'Zapisz'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Zgłoszenie nadużycia przez właściciela */}
      <Dialog open={!!abuse} onOpenChange={o => !o && setAbuse(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Zgłoś nadużycie: {abuse?.request.name || abuse?.request.email}</DialogTitle>
            <DialogDescription>
              Próba nieautoryzowanego dostępu. Osoba zniknie z listy, nie dostanie dostępu ani powiadomienia, a
              zgłoszenie (e-mail, telefon, IP, urządzenie, czas i liczba prób) zapiszemy w dzienniku bezpieczeństwa i
              przekażemy administratorowi systemu. Przy powtarzających się próbach można je zgłosić dalej, np. na
              policję.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="abuse-note">Uwagi (opcjonalnie)</Label>
            <Input
              id="abuse-note"
              placeholder="np. nie znam tej osoby, kolejna próba w tym tygodniu"
              value={abuse?.note ?? ''}
              onChange={e => abuse && setAbuse({ ...abuse, note: e.target.value })}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAbuse(null)} disabled={!!pendingBusy}>
              Anuluj
            </Button>
            <Button
              variant="destructive"
              disabled={!!pendingBusy}
              onClick={() => abuse && decide(abuse.request, 'report', abuse.note)}
            >
              {pendingBusy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              <Flag className="h-4 w-4 mr-1" /> Zgłoś i usuń z listy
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
              Z tego numeru osoba pisze do aplikacji przez WhatsApp. Wiadomości przypisujemy do jej konta i firmy. Jeden
              numer może mieć tylko jedno konto.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="member-phone">Numer telefonu</Label>
            <Input
              id="member-phone"
              type="tel"
              placeholder="+380 50 123 45 67"
              value={phoneEdit?.phone ?? ''}
              onChange={e => phoneEdit && setPhoneEdit({ ...phoneEdit, phone: e.target.value })}
            />
            <p className="text-xs text-muted-foreground">Puste pole usuwa numer.</p>
          </div>
          {phoneEdit?.pending && (
            <PendingPhoneNote pending={phoneEdit.pending} who={phoneEdit.member.name || 'Ta osoba'} />
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setPhoneEdit(null)} disabled={busy}>
              {phoneEdit?.pending ? 'Zamknij' : 'Anuluj'}
            </Button>
            <Button onClick={savePhone} disabled={busy}>
              {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {phoneEdit?.pending ? 'Wyślij nowy kod' : 'Zapisz'}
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
            <Button aria-label="Kopiuj" variant="outline" onClick={() => createdLink && copy(createdLink.link)}>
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

/** Wynik „Sprawdź w KSeF” przy prośbie o dostęp (tylko informacja – niczego nie nadaje). */
function KsefCheckBox({ check, onCheck }: { check: KsefCheck | undefined; onCheck: () => void }) {
  if (!check) {
    return (
      <div>
        <Button size="sm" variant="outline" className="h-7 text-xs" onClick={onCheck}>
          <ShieldQuestion className="h-3.5 w-3.5 mr-1" /> Sprawdź w KSeF
        </Button>
      </div>
    )
  }
  if (check.loading) {
    return (
      <div className="inline-flex items-center gap-1 text-xs text-muted-foreground">
        <Loader2 className="h-3 w-3 animate-spin" /> Sprawdzam uprawnienia w KSeF…
      </div>
    )
  }
  if ('error' in check) return <div className="text-xs text-destructive">KSeF: {check.error}</div>
  if (!check.available) return <div className="text-xs text-muted-foreground">KSeF: {check.reason}</div>
  return (
    <div className="rounded-md border bg-background px-2 py-1.5 text-xs space-y-1">
      {check.matches.length > 0 ? (
        check.matches.map(m => (
          <div key={m.id}>
            <span className="font-medium text-emerald-700 dark:text-emerald-400">
              {m.exact ? 'Jest w KSeF tej firmy' : 'Podobna osoba w KSeF'}:
            </span>{' '}
            {m.name} ({m.id}) – {m.permissions.join(', ') || 'bez uprawnień'}
          </div>
        ))
      ) : (
        <div>
          <span className="font-medium text-amber-700 dark:text-amber-400">Brak w KSeF:</span> {check.name} nie ma
          uprawnień nadanych w KSeF tej firmy (sprawdzono {check.personsInKsef} os.).
        </div>
      )}
      <div className="text-muted-foreground">
        Porównanie po imieniu i nazwisku. Właściciela z rejestru (CEIDG, VAT) KSeF na tej liście nie pokazuje – widać
        tylko uprawnienia nadane innym osobom. To informacja pomocnicza, decyzja należy do Ciebie.
      </div>
    </div>
  )
}
