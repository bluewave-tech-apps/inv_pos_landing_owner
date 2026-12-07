import { create } from 'zustand'

export type UiTheme = 'light' | 'dark' | 'system'
export type UiLocale = 'en' | 'ar'
export type UiDirection = 'ltr' | 'rtl'
export type TableDensity = 'comfortable' | 'compact'

const THEME_STORAGE_KEY = 'bw-ui-theme'
const SIDEBAR_STORAGE_KEY = 'bw-sidebar-collapsed'
const NAV_NODES_STORAGE_KEY = 'bw-expanded-nav'
const TABLE_DENSITY_STORAGE_KEY = 'bw-table-density'

function safeReadStorage(key: string): string | null {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

function safeWriteStorage(key: string, value: string): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // Ignore storage quota / private mode failures
  }
}

export interface UiState {
  sidebarCollapsed: boolean
  mobileSidebarOpen: boolean
  expandedNavNodes: Record<string, boolean>
  tableDensity: TableDensity
  commandPaletteOpen: boolean
  theme: UiTheme
  locale: UiLocale
  dir: UiDirection
  hydrated: boolean
  toggleSidebar: () => void
  setSidebarCollapsed: (collapsed: boolean) => void
  setMobileSidebarOpen: (open: boolean) => void
  toggleMobileSidebar: () => void
  toggleNavNode: (id: string) => void
  setNavNodeExpanded: (id: string, open: boolean) => void
  setTableDensity: (density: TableDensity) => void
  setCommandPaletteOpen: (open: boolean) => void
  setTheme: (theme: UiTheme) => void
  setLocale: (locale: UiLocale) => void
  hydrateFromStorage: () => void
}

export const useUiStore = create<UiState>((set, get) => ({
  sidebarCollapsed: false,
  mobileSidebarOpen: false,
  expandedNavNodes: {},
  tableDensity: 'comfortable',
  commandPaletteOpen: false,
  theme: 'light',
  locale: 'en',
  dir: 'ltr',
  hydrated: false,

  toggleSidebar: () => {
    const next = !get().sidebarCollapsed
    safeWriteStorage(SIDEBAR_STORAGE_KEY, next ? '1' : '0')
    set({ sidebarCollapsed: next })
  },

  setSidebarCollapsed: (collapsed) => {
    safeWriteStorage(SIDEBAR_STORAGE_KEY, collapsed ? '1' : '0')
    set({ sidebarCollapsed: collapsed })
  },

  setMobileSidebarOpen: (open) => set({ mobileSidebarOpen: open }),

  toggleMobileSidebar: () => set((state) => ({ mobileSidebarOpen: !state.mobileSidebarOpen })),

  toggleNavNode: (id) => {
    const current = get().expandedNavNodes
    const next = { ...current, [id]: !(current[id] ?? false) }
    safeWriteStorage(NAV_NODES_STORAGE_KEY, JSON.stringify(next))
    set({ expandedNavNodes: next })
  },

  setNavNodeExpanded: (id, open) => {
    const current = get().expandedNavNodes
    if (current[id] === open) return
    const next = { ...current, [id]: open }
    safeWriteStorage(NAV_NODES_STORAGE_KEY, JSON.stringify(next))
    set({ expandedNavNodes: next })
  },

  setTableDensity: (tableDensity) => {
    safeWriteStorage(TABLE_DENSITY_STORAGE_KEY, tableDensity)
    set({ tableDensity })
  },

  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),

  setTheme: (theme) => {
    safeWriteStorage(THEME_STORAGE_KEY, theme)
    set({ theme })
  },

  setLocale: (locale) => set({ locale, dir: locale === 'ar' ? 'rtl' : 'ltr' }),

  hydrateFromStorage: () => {
    if (get().hydrated || typeof window === 'undefined') return
    const storedTheme = safeReadStorage(THEME_STORAGE_KEY)
    const theme: UiTheme =
      storedTheme === 'light' || storedTheme === 'dark' || storedTheme === 'system'
        ? storedTheme
        : 'light'

    const storedCollapsed = safeReadStorage(SIDEBAR_STORAGE_KEY)
    const sidebarCollapsed = storedCollapsed === '1'

    const storedDensity = safeReadStorage(TABLE_DENSITY_STORAGE_KEY)
    const tableDensity: TableDensity = storedDensity === 'compact' ? 'compact' : 'comfortable'

    let expandedNavNodes: Record<string, boolean> = {}
    const storedNav = safeReadStorage(NAV_NODES_STORAGE_KEY)
    if (storedNav) {
      try {
        const parsed = JSON.parse(storedNav) as unknown
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          expandedNavNodes = Object.fromEntries(
            Object.entries(parsed).map(([k, v]) => [k, Boolean(v)]),
          )
        }
      } catch {
        expandedNavNodes = {}
      }
    }

    set({
      theme,
      sidebarCollapsed,
      tableDensity,
      expandedNavNodes,
      hydrated: true,
    })
  },
}))
