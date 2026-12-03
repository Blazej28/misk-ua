/**
 * Tylko serwer: PESEL osoby, której firmy nadają uprawnienia w KSeF (wariant „osoba”, lib/ksef/grant-target.ts).
 * Nie importuj tego pliku w komponentach 'use client' – PESEL nie może trafić do kodu przeglądarki.
 * Ekrany dostają PESEL po zalogowaniu z GET /api/ksef/grant-target (components/ksef/use-grant-pesel.ts).
 */
import { grantKind, grantWho, KSEF_ENTITY_ACTIVE, noPermissionShort } from '@/lib/ksef/grant-target'

if (typeof window !== 'undefined') throw new Error('grant-target-server: tylko po stronie serwera')

export const KSEF_GRANT_PESEL = String(process.env.KSEF_GRANT_PESEL || '84020315575').replace(/\D/g, '')

/** PESEL do pokazania zalogowanemu użytkownikowi (null, gdy uprawnienia nadaje się podmiotowi na NIP) */
export const KSEF_GRANT_PESEL_FOR_UI: string | null = KSEF_ENTITY_ACTIVE ? null : KSEF_GRANT_PESEL

export const KSEF_GRANT_WHO = grantWho(KSEF_GRANT_PESEL_FOR_UI)
export const KSEF_GRANT_KIND = grantKind(KSEF_GRANT_PESEL_FOR_UI)
export const KSEF_NO_PERMISSION_SHORT = noPermissionShort(KSEF_GRANT_PESEL_FOR_UI)
