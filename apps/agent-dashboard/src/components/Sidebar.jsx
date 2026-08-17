import React, { useEffect, useState } from 'react'
import { NavLink, useNavigate } from 'react-router-dom'
import { Home, Book, Settings, LogOut, Star } from 'lucide-react'
import clsx from 'clsx'
import { getSavedTheme } from '../lib/theme'

export default function Sidebar({ currentFilter }) {
  const navigate = useNavigate()
  const agentName = localStorage.getItem('agentName') || 'Agent'
  const agentRole = localStorage.getItem('agentRoleName') || localStorage.getItem('agentRole') || 'Role'
  const permissionsRaw = localStorage.getItem('agentPermissions')
  let agentPermissions = []
  try {
    agentPermissions = permissionsRaw ? JSON.parse(permissionsRaw) : []
  } catch {
    agentPermissions = []
  }
  const [themeMode, setThemeMode] = useState(getSavedTheme().mode)
  const canAccessAdmin = localStorage.getItem('canAccessAdminWorkspace') === 'true' || agentPermissions.includes('can_access_admin_workspace')

  useEffect(() => {
    const sync = () => setThemeMode(getSavedTheme().mode)
    window.addEventListener('dashboard-theme-updated', sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener('dashboard-theme-updated', sync)
      window.removeEventListener('storage', sync)
    }
  }, [])

  const isDark = themeMode === 'dark'

  const handleLogout = () => {
    localStorage.removeItem('companyId')
    localStorage.removeItem('companyKey')
    localStorage.removeItem('agentName')
    localStorage.removeItem('agentRole')
    localStorage.removeItem('agentRoleName')
    localStorage.removeItem('agentRoleId')
    localStorage.removeItem('agentPermissions')
    localStorage.removeItem('canAccessAdminWorkspace')
    localStorage.removeItem('rememberMe')
    navigate('/login')
  }

  const navItems = [
    { path: '/inbox', icon: Home, label: 'Inbox', filter: 'open' },
    { path: '/escalated', icon: Book, label: 'Escalated', filter: 'escalated' },
    { path: '/resolved', icon: Book, label: 'Resolved', filter: 'resolved' },
    { path: '/reviews', icon: Star, label: 'Reviews', filter: 'reviews' },
    { path: '/kb', icon: Book, label: 'Knowledge Base', filter: 'kb' },
    { path: '/settings', icon: Settings, label: 'Settings', filter: 'settings' },
  ]

  const adminItems = [
    { path: '/admin', icon: Settings, label: 'Admin', filter: 'admin' },
    { path: '/admin/structure', icon: Home, label: 'Company Structure', filter: 'admin-structure' },
    { path: '/admin/team', icon: Home, label: 'Team Management', filter: 'admin-team' },
    { path: '/admin/roles', icon: Settings, label: 'Permissions / Roles', filter: 'admin-roles' },
    { path: '/admin/company-settings', icon: Settings, label: 'Company Settings', filter: 'admin-company' },
    { path: '/admin/audit', icon: Book, label: 'Audit Logs', filter: 'admin-audit' },
  ]

  return (
    <aside className={clsx('w-72 min-h-screen flex flex-col sticky top-0 shadow-sm', isDark ? 'bg-slate-950 text-slate-100 border-r border-slate-800' : 'bg-white text-gray-900 border-r border-gray-200')}>
      <div className={clsx('px-5 py-5', isDark ? 'border-b border-slate-800' : 'border-b border-gray-200')}>
        <div className="text-lg font-bold" style={{ color: 'var(--app-primary)' }}>Helpdesk</div>
        <div className={clsx('text-xs mt-1', isDark ? 'text-slate-400' : 'text-gray-500')}>Agent Dashboard</div>
      </div>

      <nav className="flex-1 py-4 overflow-y-auto">
        {navItems.map((item) => {
          const Icon = item.icon
          const isActive = currentFilter === item.filter
          return (
            <NavLink
              key={item.path}
              to={item.path}
              className={clsx(
                'flex items-center gap-3 px-4 py-3 mx-3 rounded-xl transition-colors',
                isActive
                  ? (isDark ? 'bg-slate-700 text-white' : 'bg-gray-100 text-gray-900')
                  : (isDark ? 'text-slate-300 hover:bg-slate-800' : 'text-gray-600 hover:bg-gray-100')
              )}
            >
              <Icon size={18} />
              <span>{item.label}</span>
            </NavLink>
          )
        })}

        {canAccessAdmin ? (
          <>
            <div className={clsx('mx-5 mt-5 mb-2 text-[11px] uppercase tracking-[0.18em] font-semibold', isDark ? 'text-slate-500' : 'text-gray-400')}>
              Admin Workspace
            </div>
            {adminItems.map((item) => {
              const Icon = item.icon
              const isActive = currentFilter === item.filter
              return (
                <NavLink
                  key={item.path}
                  to={item.path}
                  className={clsx(
                    'flex items-center gap-3 px-4 py-3 mx-3 rounded-xl transition-colors',
                    isActive
                      ? (isDark ? 'bg-slate-700 text-white' : 'bg-gray-100 text-gray-900')
                      : (isDark ? 'text-slate-300 hover:bg-slate-800' : 'text-gray-600 hover:bg-gray-100')
                  )}
                >
                  <Icon size={18} />
                  <span>{item.label}</span>
                </NavLink>
              )
            })}
          </>
        ) : null}
      </nav>

      <div className={clsx('p-4 mt-auto', isDark ? 'border-t border-slate-800' : 'border-t border-gray-200')}>
        <div className={clsx('rounded-2xl p-4', isDark ? 'bg-slate-900 border border-slate-800' : 'bg-gray-50 border border-gray-200')}>
          <div className="flex items-center gap-3 mb-4">
            <div className="w-11 h-11 rounded-2xl flex items-center justify-center text-white font-semibold shadow-sm" style={{ background: 'var(--app-primary)' }}>
            {agentName[0]?.toUpperCase()}
            </div>
            <div className="flex-1 min-w-0">
              <div className={clsx('text-sm font-semibold truncate', isDark ? 'text-white' : 'text-gray-900')}>{agentName}</div>
              <div className={clsx('text-xs mt-0.5 truncate', isDark ? 'text-slate-400' : 'text-gray-500')}>{agentRole}</div>
            </div>
          </div>
          <button
            onClick={handleLogout}
            className={clsx(
              'w-full flex items-center gap-2 px-3 py-2 rounded-xl transition-colors text-sm',
              isDark ? 'text-slate-300 hover:bg-slate-800 hover:text-red-400' : 'text-gray-600 hover:bg-white hover:text-red-500'
            )}
          >
            <LogOut size={16} />
            <span>Logout</span>
          </button>
        </div>
      </div>
    </aside>
  )
}
