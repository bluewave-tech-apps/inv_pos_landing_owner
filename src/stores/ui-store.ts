import { create } from 'zustand'

export type UiTheme = 'light' | 'dark' | 'system'
export type UiLocale = 'en' | 'ar'
export type UiDirection = 'ltr' | 'rtl'

export interface UiState {
  sidebarCollapsed: boolean
  theme: UiTheme
  locale: UiLocale
  dir: UiDirection
  toggleSidebar: () => void
  setSidebarCollapsed: (collapsed: boolean) => void
  setTheme: (theme: UiTheme) => void
  setLocale: (locale: UiLocale) => void
}

export const useUiStore = create<UiState>((set) => ({
  sidebarCollapsed: false,
  theme: 'light',
  locale: 'en',
  dir: 'ltr',
  toggleSidebar: () => set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
  setSidebarCollapsed: (collapsed) => set({ sidebarCollapsed: collapsed }),
  setTheme: (theme) => set({ theme }),
  setLocale: (locale) => set({ locale, dir: locale === 'ar' ? 'rtl' : 'ltr' }),
}))
