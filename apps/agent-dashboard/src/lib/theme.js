const THEME_KEY = 'agentDashboardTheme'

const DEFAULT_THEME = {
  mode: 'light',
  primary: '#2563eb',
  secondary: '#10b981',
  baseSurface: '#f8fafc',
}

export function getDefaultTheme() {
  return { ...DEFAULT_THEME }
}

export function getSavedTheme() {
  try {
    const raw = localStorage.getItem(THEME_KEY)
    if (!raw) return getDefaultTheme()
    const parsed = JSON.parse(raw)
    return {
      ...DEFAULT_THEME,
      ...parsed,
    }
  } catch {
    return getDefaultTheme()
  }
}

export function applyDashboardTheme(themeInput) {
  const theme = { ...DEFAULT_THEME, ...(themeInput || {}) }
  const mode = ['light', 'dark', 'custom'].includes(theme.mode) ? theme.mode : 'light'
  const root = document.documentElement

  root.setAttribute('data-theme-mode', mode)
  root.style.setProperty('--app-primary', theme.primary)
  root.style.setProperty('--app-secondary', theme.secondary)

  if (mode === 'dark') {
    root.style.setProperty('--app-bg', '#020617')
    root.style.setProperty('--app-surface', '#0f172a')
    root.style.setProperty('--app-text', '#e2e8f0')
  } else if (mode === 'custom') {
    root.style.setProperty('--app-bg', theme.baseSurface || '#f8fafc')
    root.style.setProperty('--app-surface', '#ffffff')
    root.style.setProperty('--app-text', '#0f172a')
  } else {
    root.style.setProperty('--app-bg', '#f8fafc')
    root.style.setProperty('--app-surface', '#ffffff')
    root.style.setProperty('--app-text', '#0f172a')
  }

  return theme
}

export function saveDashboardTheme(themeInput) {
  const theme = applyDashboardTheme(themeInput)
  localStorage.setItem(THEME_KEY, JSON.stringify(theme))
  window.dispatchEvent(new CustomEvent('dashboard-theme-updated', { detail: theme }))
  return theme
}
