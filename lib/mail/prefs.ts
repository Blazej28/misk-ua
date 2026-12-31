/** Układ Poczty wybrany przez osobę (zapamiętany na jej koncie, wspólny dla wszystkich urządzeń). */
export type ReadingPane = 'right' | 'bottom' | 'off'
export type ListDensity = 'comfortable' | 'compact'

export interface MailFolderPrefs {
  /** Ulubione foldery w kolejności ustawionej przez osobę (przeciąganie). */
  fav: string[]
  /** Foldery schowane z listy (dalej dostępne pod „Pokaż ukryte”). */
  hidden: string[]
}

export interface MailPrefs {
  pane: ReadingPane
  density: ListDensity
  avatars: boolean
  previewText: boolean
  foldersCollapsed: boolean
  /** Szerokość kolumny folderów i listy (px) oraz wysokość listy przy podglądzie na dole (px). */
  folderW: number
  listW: number
  listH: number
  folders: Record<string, MailFolderPrefs>
}

export const DEFAULT_MAIL_PREFS: MailPrefs = {
  pane: 'right',
  density: 'comfortable',
  avatars: true,
  previewText: true,
  foldersCollapsed: false,
  folderW: 232,
  listW: 380,
  listH: 320,
  folders: {},
}

const clamp = (v: unknown, min: number, max: number, def: number) => {
  const n = Number(v)
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : def
}
const ids = (v: unknown) =>
  Array.isArray(v)
    ? v
        .filter((x): x is string => typeof x === 'string')
        .map(x => x.slice(0, 500))
        .slice(0, 200)
    : []

/** Bezpieczne odczytanie zapisanych ustawień (nieznane pola pomijamy, wartości przycinamy). */
export function normalizeMailPrefs(raw: unknown): MailPrefs {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const folders: Record<string, MailFolderPrefs> = {}
  if (r.folders && typeof r.folders === 'object') {
    for (const [k, v] of Object.entries(r.folders as Record<string, unknown>).slice(0, 30)) {
      if (!/^[0-9a-f-]{36}$/i.test(k) || !v || typeof v !== 'object') continue
      const f = v as Record<string, unknown>
      folders[k] = { fav: ids(f.fav), hidden: ids(f.hidden) }
    }
  }
  return {
    pane: r.pane === 'bottom' || r.pane === 'off' ? r.pane : 'right',
    density: r.density === 'compact' ? 'compact' : 'comfortable',
    avatars: r.avatars !== false,
    previewText: r.previewText !== false,
    foldersCollapsed: r.foldersCollapsed === true,
    folderW: clamp(r.folderW, 180, 420, DEFAULT_MAIL_PREFS.folderW),
    listW: clamp(r.listW, 280, 760, DEFAULT_MAIL_PREFS.listW),
    listH: clamp(r.listH, 160, 900, DEFAULT_MAIL_PREFS.listH),
    folders,
  }
}
