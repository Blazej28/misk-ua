'use client'

import {
  AlertTriangle,
  Building2,
  ChevronDown,
  LayoutPanelLeft,
  Loader2,
  Mail,
  Megaphone,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings,
} from 'lucide-react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { useContextMenuActions } from '@/components/context-menu/page-actions'
import { CalendarEventDialog } from '@/components/gcal/calendar-event-dialog'
import { MT } from '@/lib/mail/texts'
import { MailSelectionMenu } from '@/components/mail/mail-selection-menu'
import { MailSetupDialog } from '@/components/mail/mail-setup-dialog'
import { MailComposeDialog } from '@/components/mail/mail-compose-dialog'
import { MailProtocolDialog } from '@/components/mail/mail-protocol-dialog'
import { DocumentNextActions } from '@/components/documents/document-next-actions'
import { OfficeCompanyBar } from '@/lib/office/use-office-company'
import { FolderPane } from '@/components/mail/mail-folders'
import { IconAction, SenderAvatar, Splitter } from '@/components/mail/mail-ui'
import { MISK_INBOX_ID } from '@/components/mail/mail-nav-store'
import { MiskAvatar, MiskInboxPanel } from '@/components/mail/misk-inbox-panel'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { addrFull, longDate } from '@/components/mail/app/mail-app-format'
import { MailListPanel } from '@/components/mail/app/mail-list-panel'
import { MailReaderPanel } from '@/components/mail/app/mail-reader-panel'
import { useMailApp } from '@/components/mail/app/use-mail-app'
import { AccountSettingsDialog } from '@/components/mail/mail-account-settings-dialog'

/** scope 'private' = Poczta w części Prywatne (tylko prywatne skrzynki osoby, bez udostępniania). */
export function MailApp(props: { scope?: 'company' | 'private' }) {
  const a = useMailApp(props)
  const {
    priv,
    currentUser,
    mc,
    companyId,
    docCompanyId,
    title,
    msStart,
    loading,
    miskReload,
    setMiskReload,
    loadError,
    presets,
    microsoft,
    accounts,
    accountId,
    folder,
    folders,
    setAccounts,
    setFolder,
    selectAccount,
    foldersInSidebar,
    listBusy,
    msg,
    setupOpen,
    setSetupOpen,
    settingsOpen,
    setSettingsOpen,
    draft,
    setDraft,
    protocol,
    setProtocol,
    protocolReplying,
    setProtocolReplying,
    prefs,
    updatePrefs,
    updateFolders,
    resetPrefs,
    drag,
    setDrag,
    folderW,
    account,
    currentFolder,
    loadAccounts,
    loadFolders,
    loadList,
    startCompose,
    readOnly,
    composeAccounts,
    attActions,
    openProtocol,
    textSel,
    setTextSel,
    calSource,
    setCalSource,
    sendText,
    forwardFiles,
    misk,
    isMisk,
    fPrefs,
    pane,
    showMsgOnly,
  } = a
  // Prawy przycisk myszy na stronie Poczty (obok „Nowa wiadomość”, „Odśwież” z nagłówka)
  useContextMenuActions([
    { label: MT.addAccount, run: () => setSetupOpen(true) },
    ...(account && !isMisk ? [{ label: MT.editOrRemoveAccount, run: () => setSettingsOpen(true) }] : []),
  ])

  if (loading) {
    return (
      <div className="flex items-center gap-2 p-6 text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
      </div>
    )
  }

  const setup = (
    <MailSetupDialog
      open={setupOpen}
      onOpenChange={setSetupOpen}
      presets={presets}
      microsoft={microsoft}
      defaultName={currentUser?.name ?? ''}
      isPrivate={priv}
      companyId={priv ? null : companyId}
      onConnected={a => loadAccounts(a.id)}
    />
  )

  if (loadError || (!accounts.length && !misk)) {
    return (
      <div className="mx-auto max-w-3xl space-y-6 p-4 md:p-8">
        <div className="space-y-1">
          <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
          <p className="text-muted-foreground">{priv ? MT.privateHint : MT.pageHint}</p>
        </div>
        {loadError ? (
          <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
            {loadError}
          </p>
        ) : (
          <div className="relative overflow-hidden rounded-3xl border bg-gradient-to-br from-primary/10 via-card to-card p-10 text-center shadow-sm">
            <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/30">
              <Mail className="h-8 w-8" />
            </div>
            <p className="mb-1 text-lg font-semibold">{MT.noAccounts}</p>
            <p className="mx-auto mb-6 max-w-md text-sm text-muted-foreground">
              {priv ? MT.privateNoAccountsHint : MT.noAccountsHint}
            </p>
            <Button size="lg" className="rounded-xl" onClick={() => setSetupOpen(true)}>
              <Plus className="mr-2 h-4 w-4" />
              {MT.addAccount}
            </Button>
          </div>
        )}
        {setup}
      </div>
    )
  }

  const listPanel = <MailListPanel a={a} />

  const readerPanel = <MailReaderPanel a={a} />

  const layoutMenu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="ghost" className="h-9 rounded-xl px-2.5" title={MT.layout}>
          <LayoutPanelLeft className="h-4 w-4 md:mr-1.5" />
          <span className="hidden md:inline">{MT.layout}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel>{MT.layoutReading}</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={pane} onValueChange={v => updatePrefs({ pane: v as typeof pane })}>
          <DropdownMenuRadioItem value="right">{MT.layoutRight}</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="bottom">{MT.layoutBottom}</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="off">{MT.layoutOff}</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>{MT.layoutDensity}</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={prefs.density}
          onValueChange={v => updatePrefs({ density: v as typeof prefs.density })}
        >
          <DropdownMenuRadioItem value="comfortable">{MT.layoutComfortable}</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="compact">{MT.layoutCompact}</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuCheckboxItem checked={prefs.avatars} onCheckedChange={v => updatePrefs({ avatars: !!v })}>
          {MT.layoutAvatars}
        </DropdownMenuCheckboxItem>
        <DropdownMenuCheckboxItem checked={prefs.previewText} onCheckedChange={v => updatePrefs({ previewText: !!v })}>
          {MT.layoutPreviewText}
        </DropdownMenuCheckboxItem>
        {!foldersInSidebar && (
          <DropdownMenuCheckboxItem
            checked={!prefs.foldersCollapsed}
            onCheckedChange={v => updatePrefs({ foldersCollapsed: !v })}
          >
            {MT.layoutShowFolders}
          </DropdownMenuCheckboxItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={resetPrefs}>
          <RotateCcw className="mr-2 h-4 w-4" />
          {MT.layoutReset}
        </DropdownMenuItem>
        <p className="px-2 pb-1.5 pt-1 text-[11px] leading-snug text-muted-foreground">{MT.layoutSavedHint}</p>
      </DropdownMenuContent>
    </DropdownMenu>
  )

  return (
    <div className="flex h-[calc(100dvh-7rem)] min-h-[520px] flex-col gap-3 p-2 md:p-4">
      {/* Nagłówek */}
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-1 text-2xl font-semibold tracking-tight">{title}</h1>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="flex h-10 max-w-[320px] items-center gap-2 rounded-xl border bg-card px-2 pr-2.5 text-left shadow-sm transition hover:border-primary/40"
            >
              {isMisk ? (
                <MiskAvatar size={28} />
              ) : (
                <SenderAvatar
                  addr={account ? { name: account.label || account.sender_name || '', address: account.email } : null}
                  size={28}
                />
              )}
              {isMisk ? (
                <span className="min-w-0">
                  <span className="block truncate text-[13px] font-semibold leading-tight">{MT.miskName}</span>
                  <span className="block truncate text-[11px] leading-tight text-muted-foreground">
                    {misk!.address}
                  </span>
                </span>
              ) : (
                <span className="min-w-0">
                  <span className="block truncate text-[13px] font-semibold leading-tight">
                    {account?.label || account?.email}
                  </span>
                  <span className="block truncate text-[11px] leading-tight text-muted-foreground">
                    {account?.label
                      ? account.email
                      : account?.role === 'member' && account.owner_name
                        ? MT.sharedBy(account.owner_name)
                        : account?.shared_count
                          ? MT.sharedWith(account.shared_count)
                          : (account?.sender_name ?? '')}
                  </span>
                </span>
              )}
              <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-80">
            <DropdownMenuLabel>{MT.accounts}</DropdownMenuLabel>
            {misk && (
              <DropdownMenuItem
                onClick={() => selectAccount(MISK_INBOX_ID)}
                className={`gap-2.5 py-2 ${isMisk ? 'bg-primary/10' : ''}`}
              >
                <MiskAvatar size={28} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium">{MT.miskName}</span>
                  <span className="block truncate text-[11px] text-muted-foreground">{misk.address}</span>
                </span>
                {misk.open > 0 && (
                  <span className="rounded-full bg-red-500 px-1.5 text-[10.5px] font-semibold text-white">
                    {misk.open}
                  </span>
                )}
              </DropdownMenuItem>
            )}
            {accounts.map(a => (
              <DropdownMenuItem
                key={a.id}
                onClick={() => selectAccount(a.id)}
                className={`gap-2.5 py-2 ${a.id === accountId ? 'bg-primary/10' : ''}`}
              >
                <SenderAvatar addr={{ name: a.label || a.sender_name || '', address: a.email }} size={28} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium">{a.label || a.email}</span>
                  <span className="block truncate text-[11px] text-muted-foreground">
                    {a.label ? a.email : ''}
                    {a.role === 'member' && a.owner_name
                      ? ` ${MT.sharedBy(a.owner_name)}`
                      : a.shared_count
                        ? ` ${MT.sharedWith(a.shared_count)}`
                        : ''}
                  </span>
                </span>
                {a.last_error && <AlertTriangle className="h-4 w-4 text-amber-700 dark:text-amber-400" />}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => setSetupOpen(true)}>
              <Plus className="mr-2 h-4 w-4" />
              {MT.addAccount}
            </DropdownMenuItem>
            {account && (
              <DropdownMenuItem onClick={() => setSettingsOpen(true)}>
                <Settings className="mr-2 h-4 w-4" />
                {MT.settings}
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        {!isMisk && account && (
          <IconAction label={MT.settings} onClick={() => setSettingsOpen(true)}>
            <Settings className="h-4 w-4" />
          </IconAction>
        )}
        <div className="ml-auto flex items-center gap-1.5">
          {!priv && (
            <Button asChild variant="ghost" className="h-10 rounded-xl px-3" data-tour="mailing-link">
              <Link href="/poczta/mailing" aria-label="Lista mailingowa" title="Lista mailingowa">
                <Megaphone className="h-4 w-4 sm:mr-2" />
                <span className="hidden sm:inline">Lista mailingowa</span>
              </Link>
            </Button>
          )}
          {!isMisk && layoutMenu}
          <IconAction
            label={MT.refresh}
            disabled={!isMisk && listBusy}
            onClick={() =>
              isMisk
                ? (setMiskReload(k => k + 1), loadAccounts())
                : accountId && (loadFolders(accountId), loadList(0, false))
            }
          >
            <RefreshCw className={`h-4 w-4 ${!isMisk && listBusy ? 'animate-spin' : ''}`} />
          </IconAction>
          {composeAccounts.length > 0 && (
            <Button
              className="h-10 rounded-xl px-4 shadow-md shadow-primary/25"
              title={MT.cwNewShortcut}
              onClick={() => startCompose('new')}
            >
              <Pencil className="mr-2 h-4 w-4" />
              {MT.newMessage}
            </Button>
          )}
        </div>
      </div>

      {account?.last_error && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
          <AlertTriangle className="h-4 w-4" />
          <span className="flex-1">{account.last_error}</span>
          {account.role === 'member' ? null : account.provider === 'microsoft' ? (
            <Button
              size="sm"
              variant="outline"
              className="rounded-lg"
              onClick={() => (window.location.href = msStart(account.email))}
            >
              {MT.reconnect}
            </Button>
          ) : (
            <Button size="sm" variant="outline" className="rounded-lg" onClick={() => setSettingsOpen(true)}>
              {MT.reconnect}
            </Button>
          )}
        </div>
      )}

      {/* Panel księgowej: skrzynki biura, załączniki do firmy klienta */}
      {mc.askOffice && <OfficeCompanyBar state={mc.officeState} />}
      {mc.split && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          <Building2 className="h-3.5 w-3.5" />
          <span>{MT.officeMailHint(mc.companyName ?? '', mc.docCompanyName ?? '')}</span>
        </div>
      )}

      {/* Adres MiSK firmy: lista maili przyjętych przez MiSK (bez IMAP) */}
      {isMisk && (
        <MiskInboxPanel
          companyId={companyId!}
          info={misk!}
          reloadKey={miskReload}
          hasOwnAccounts={accounts.length > 0}
          userKey={currentUser?.id ?? 'me'}
        />
      )}

      {/* Foldery | lista | podgląd – granice przeciąga się myszką */}
      <div className={`min-h-0 flex-1 ${isMisk ? 'hidden' : 'flex'}`}>
        {!foldersInSidebar && (
          <>
            <div
              className={`hidden min-h-0 md:flex ${showMsgOnly && pane === 'off' ? 'md:hidden' : ''}`}
              style={prefs.foldersCollapsed ? undefined : { width: folderW }}
            >
              <div className="min-h-0 flex-1">
                <FolderPane
                  folders={folders}
                  current={folder}
                  onSelect={setFolder}
                  prefs={fPrefs}
                  onChange={fn => accountId && updateFolders(accountId, fn)}
                  collapsed={prefs.foldersCollapsed}
                  onCollapsedChange={v => updatePrefs({ foldersCollapsed: v })}
                />
              </div>
            </div>
            {!prefs.foldersCollapsed && (
              <Splitter
                dir="x"
                label={MT.layoutDrag}
                onMove={d => setDrag({ folderW: Math.min(420, Math.max(180, prefs.folderW + d)) })}
                onEnd={() => (drag?.folderW && updatePrefs({ folderW: drag.folderW }), setDrag(null))}
              />
            )}
            {prefs.foldersCollapsed && <div className="hidden w-2 md:block" />}
          </>
        )}
        {pane === 'bottom' ? (
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            {listPanel}
            <Splitter
              dir="y"
              label={MT.layoutDrag}
              onMove={d => setDrag({ listH: Math.min(900, Math.max(160, prefs.listH + d)) })}
              onEnd={() => (drag?.listH && updatePrefs({ listH: drag.listH }), setDrag(null))}
            />
            {readerPanel}
          </div>
        ) : pane === 'right' ? (
          <>
            {listPanel}
            <Splitter
              dir="x"
              label={MT.layoutDrag}
              onMove={d => setDrag({ listW: Math.min(760, Math.max(280, prefs.listW + d)) })}
              onEnd={() => (drag?.listW && updatePrefs({ listW: drag.listW }), setDrag(null))}
            />
            {readerPanel}
          </>
        ) : (
          <div className="flex min-h-0 min-w-0 flex-1">
            {showMsgOnly ? (
              readerPanel
            ) : (
              <div className="flex min-h-0 min-w-0 flex-1 [&>section]:!w-auto [&>section]:flex-1">{listPanel}</div>
            )}
          </div>
        )}
      </div>

      {setup}
      {account && (
        <AccountSettingsDialog
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
          account={account}
          companyId={priv ? null : companyId}
          companyName={priv ? null : mc.companyName}
          onSaved={a =>
            setAccounts(cur => cur.map(x => (x.id === a.id ? { ...a, shown_in: a.shown_in ?? x.shown_in } : x)))
          }
          onRemoved={() => {
            setSettingsOpen(false)
            loadAccounts()
          }}
        />
      )}
      <MailSelectionMenu
        sel={textSel}
        companyId={docCompanyId}
        mail={{
          subject: msg?.subject ?? '',
          from: msg?.from ? addrFull(msg.from) : '',
          fromName: msg?.from?.name || msg?.from?.address || '',
          date: longDate(msg?.date ?? null),
        }}
        onClose={() => setTextSel(null)}
        onSend={sendText}
        onPdfSaved={(id, file) => attActions.openDoc(id, file)}
      />
      {docCompanyId && (
        <DocumentNextActions
          companyId={docCompanyId}
          docIds={attActions.docIds}
          preselect={attActions.preselect}
          suspended={!!protocol || !!draft}
          onDeleted={attActions.forget}
          onClose={attActions.close}
          mail={{
            texts: [msg?.subject ?? '', msg?.from ? addrFull(msg.from) : ''],
            onMail: ids => {
              // okno akcji chowa się na czas pisania maila i wraca z resztą dokumentów
              const files = ids.map(attActions.fileFor).filter((f): f is File => !!f)
              forwardFiles(files)
            },
            onProtocol: openProtocol,
          }}
        />
      )}
      <CalendarEventDialog open={!!calSource} source={calSource} onOpenChange={v => !v && setCalSource(null)} />
      <MailProtocolDialog
        protocol={protocol}
        companyId={docCompanyId}
        open={!protocolReplying}
        onChange={setProtocol}
        onReply={
          protocol?.msgId && msg?.id === protocol.msgId && !readOnly
            ? files => {
                setProtocolReplying(true)
                startCompose('replyAll', files)
              }
            : undefined
        }
        onClose={() => {
          setProtocol(null)
          setProtocolReplying(false)
        }}
      />
      <MailComposeDialog
        draft={draft}
        accounts={composeAccounts}
        companyId={docCompanyId}
        signatureCompanyId={priv ? null : companyId}
        userKey={currentUser?.id ?? 'me'}
        onClose={() => {
          setDraft(null)
          setProtocolReplying(false)
        }}
        onSent={id => {
          setDraft(null)
          if (protocolReplying) {
            setProtocolReplying(false)
            setProtocol(p => (p ? { ...p, replied: true } : p))
          }
          if (id === accountId && (currentFolder?.role === 'sent' || draft?.source)) loadList(0, false)
        }}
      />
    </div>
  )
}
