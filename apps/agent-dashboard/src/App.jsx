import React, { useEffect } from 'react'
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider } from './context/AuthContext'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import Settings from './pages/Settings'
import KbPage from './pages/KbPage'
import Reviews from './pages/Reviews'
import AdminWorkspace from './pages/AdminWorkspace'
import TeamManagementPage from './pages/TeamManagementPage'
import PermissionsRolesPage from './pages/PermissionsRolesPage'
import CompanySettingsPage from './pages/CompanySettingsPage'
import AuditLogsPage from './pages/AuditLogsPage'
import CompanyStructurePage from './pages/CompanyStructurePage'
import { applyDashboardTheme, getSavedTheme } from './lib/theme'

// Protected route: redirect to login if not authenticated
function ProtectedRoute({ children }) {
  const isAuthed = localStorage.getItem('companyId') && localStorage.getItem('companyKey')
  return isAuthed ? children : <Navigate to="/login" replace />
}

function RoleProtectedRoute({ allowedRoles, children }) {
  const isAuthed = localStorage.getItem('companyId') && localStorage.getItem('companyKey')
  const permissionsRaw = localStorage.getItem('agentPermissions')
  const canAccessAdminWorkspace = localStorage.getItem('canAccessAdminWorkspace') === 'true'
  let permissions = []
  try {
    permissions = permissionsRaw ? JSON.parse(permissionsRaw) : []
  } catch {
    permissions = []
  }
  if (!isAuthed) return <Navigate to="/login" replace />
  if (allowedRoles?.includes('permission:can_access_admin_workspace')) {
    return canAccessAdminWorkspace || permissions.includes('can_access_admin_workspace')
      ? children
      : <Navigate to="/settings" replace />
  }
  return children
}

export default function App() {
  useEffect(() => {
    applyDashboardTheme(getSavedTheme())
    const syncTheme = () => applyDashboardTheme(getSavedTheme())
    window.addEventListener('dashboard-theme-updated', syncTheme)
    window.addEventListener('storage', syncTheme)
    return () => {
      window.removeEventListener('dashboard-theme-updated', syncTheme)
      window.removeEventListener('storage', syncTheme)
    }
  }, [])

  return (
    <AuthProvider>
      <Router>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route
            path="/inbox"
            element={
              <ProtectedRoute>
                <Dashboard filter="open" />
              </ProtectedRoute>
            }
          />
          <Route
            path="/escalated"
            element={
              <ProtectedRoute>
                <Dashboard filter="escalated" />
              </ProtectedRoute>
            }
          />
          <Route
            path="/resolved"
            element={
              <ProtectedRoute>
                <Dashboard filter="resolved" />
              </ProtectedRoute>
            }
          />
          <Route
            path="/kb"
            element={
              <ProtectedRoute>
                <KbPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/reviews"
            element={
              <ProtectedRoute>
                <Reviews />
              </ProtectedRoute>
            }
          />
          <Route
            path="/settings"
            element={
              <ProtectedRoute>
                <Settings />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin"
            element={
              <RoleProtectedRoute allowedRoles={['permission:can_access_admin_workspace']}>
                <AdminWorkspace />
              </RoleProtectedRoute>
            }
          />
          <Route
            path="/admin/structure"
            element={
              <RoleProtectedRoute allowedRoles={['permission:can_access_admin_workspace']}>
                <CompanyStructurePage />
              </RoleProtectedRoute>
            }
          />
          <Route
            path="/admin/team"
            element={
              <RoleProtectedRoute allowedRoles={['permission:can_access_admin_workspace']}>
                <TeamManagementPage />
              </RoleProtectedRoute>
            }
          />
          <Route
            path="/admin/roles"
            element={
              <RoleProtectedRoute allowedRoles={['permission:can_access_admin_workspace']}>
                <PermissionsRolesPage />
              </RoleProtectedRoute>
            }
          />
          <Route
            path="/admin/company-settings"
            element={
              <RoleProtectedRoute allowedRoles={['permission:can_access_admin_workspace']}>
                <CompanySettingsPage />
              </RoleProtectedRoute>
            }
          />
          <Route
            path="/admin/audit"
            element={
              <RoleProtectedRoute allowedRoles={['permission:can_access_admin_workspace']}>
                <AuditLogsPage />
              </RoleProtectedRoute>
            }
          />
          <Route path="/" element={<Navigate to="/login" replace />} />
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
      </Router>
    </AuthProvider>
  )
}
