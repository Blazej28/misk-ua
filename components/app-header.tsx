'use client'

import { Bell, Search, LogOut, Settings } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { SidebarTrigger } from '@/components/ui/sidebar'
import { Separator } from '@/components/ui/separator'
import { CompanySwitcher } from '@/components/company-switcher'
import { ThemeToggle } from '@/components/theme-toggle'
import { useApp } from '@/lib/context'
import { useAuth } from '@/lib/auth'
import { Badge } from '@/components/ui/badge'
import { useEffect, useState } from 'react'
import Link from 'next/link'

// App Header component for the dashboard
export function AppHeader() {
  const { currentUser, activeCompany } = useApp()
  const { logout } = useAuth()
  // Prawdziwe powiadomienia tej osoby w wybranej firmie (serwer filtruje po osobie i jej uprawnieniach)
  const [notifications, setNotifications] = useState<{ id: string; title: string; body: string | null; status: string }[]>([])
  const [unreadNotifications, setUnreadNotifications] = useState(0)
  useEffect(() => {
    if (!activeCompany?.id) {
      setNotifications([])
      setUnreadNotifications(0)
      return
    }
    let cancelled = false
    fetch(`/api/notifications?company_id=${encodeURIComponent(activeCompany.id)}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (!d || cancelled) return
        setNotifications(d.notifications ?? [])
        setUnreadNotifications(d.unread_count ?? 0)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [activeCompany?.id])
  const initials = (currentUser?.name ?? '')
    .split(' ')
    .filter(Boolean)
    .map(n => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()
  
  return (
    <header className="sticky top-0 z-40 flex h-16 items-center gap-2 border-b border-border/70 bg-background/75 px-4 backdrop-blur-xl backdrop-saturate-150 supports-[backdrop-filter]:bg-background/65 lg:px-8">
      <SidebarTrigger className="-ml-1 h-9 w-9 rounded-lg text-muted-foreground hover:text-foreground" />
      
      <Separator orientation="vertical" className="mx-1 h-6 bg-border/80" />
      
      <CompanySwitcher />
      
      <div className="flex-1" />
      
      {/* Search */}
      <div className="relative mr-2 hidden md:block">
        <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          placeholder="Szukaj..."
          className="h-10 w-72 rounded-xl border-border/80 bg-muted/60 pl-10 pr-14 shadow-none transition-all focus-visible:w-80 focus-visible:bg-card"
        />
        <kbd className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 rounded-md border border-border bg-card px-1.5 py-0.5 font-sans text-[10px] font-semibold text-muted-foreground shadow-[0_1px_0_oklch(0.25_0.05_262/0.08)]">
          Ctrl K
        </kbd>
      </div>
      
      {/* Theme Toggle */}
      <ThemeToggle />
      
      {/* Settings Button */}
      <Link href="/settings" className="hidden sm:block">
        <Button variant="ghost" size="icon" title="Ustawienia" className="rounded-xl text-muted-foreground hover:text-foreground">
          <Settings className="h-[18px] w-[18px]" />
        </Button>
      </Link>
      
      {/* Notifications */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="relative rounded-xl text-muted-foreground hover:text-foreground">
            <Bell className="h-[18px] w-[18px]" />
            {unreadNotifications > 0 && (
              <Badge 
                className="absolute -top-0.5 -right-0.5 h-[18px] min-w-[18px] rounded-full border-0 p-0 px-1 flex items-center justify-center text-[10px] font-bold bg-[linear-gradient(140deg,oklch(0.68_0.21_25),oklch(0.58_0.22_20))] text-white ring-2 ring-background shadow-[0_4px_10px_-2px_oklch(0.6_0.22_25/0.5)]"
              >
                {unreadNotifications}
              </Badge>
            )}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-80">
          <DropdownMenuLabel>Powiadomienia</DropdownMenuLabel>
          <DropdownMenuSeparator />
          {notifications.length === 0 && (
            <div className="px-2 py-4 text-center text-sm text-muted-foreground">Brak powiadomień</div>
          )}
          {notifications.slice(0, 5).map(notification => (
            <DropdownMenuItem key={notification.id} asChild className="flex flex-col items-start gap-1 cursor-pointer">
              <Link href="/client/notifications">
                <div className="flex items-center gap-2 w-full">
                  <span className="font-medium text-sm">{notification.title}</span>
                  {notification.status === 'unread' && <span className="h-2 w-2 rounded-full bg-primary ml-auto" />}
                </div>
                {notification.body && <span className="line-clamp-2 text-xs text-muted-foreground">{notification.body}</span>}
              </Link>
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild className="text-center justify-center text-primary cursor-pointer">
            <Link href="/client/notifications">Zobacz wszystkie</Link>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      
      {/* User Menu */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" className="ml-1 h-10 gap-2 rounded-xl pl-1 pr-2.5" title={currentUser.name}>
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[linear-gradient(140deg,oklch(0.74_0.14_166),oklch(0.45_0.12_240))] text-[12px] font-semibold text-white shadow-[0_4px_12px_-4px_oklch(0.55_0.13_200/0.6)] ring-2 ring-background">
              {initials}
            </span>
            <span className="hidden max-w-[140px] truncate text-sm font-medium lg:inline">{currentUser.name.split(' ')[0]}</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuLabel>
            <div className="flex flex-col">
              <span>{currentUser.name}</span>
              <span className="text-xs font-normal text-muted-foreground">{currentUser.email}</span>
            </div>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem 
            onClick={logout}
            className="cursor-pointer text-red-600 focus:text-red-600"
          >
            <LogOut className="h-4 w-4 mr-2" />
            Wyloguj się
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  )
}
