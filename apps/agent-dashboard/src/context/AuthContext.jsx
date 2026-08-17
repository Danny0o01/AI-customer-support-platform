import React, { createContext, useContext, useEffect, useState } from 'react'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [auth, setAuth] = useState(() => {
    // Load from localStorage on mount
    const companyId = localStorage.getItem('companyId')
    const companyKey = localStorage.getItem('companyKey')
    const agentName = localStorage.getItem('agentName')
    const agentRole = localStorage.getItem('agentRole')
    const agentRoleId = localStorage.getItem('agentRoleId')
    const agentPermissionsRaw = localStorage.getItem('agentPermissions')
    const canAccessAdminWorkspace = localStorage.getItem('canAccessAdminWorkspace')
    const agentRoleName = localStorage.getItem('agentRoleName')
    let agentPermissions = []
    try {
      agentPermissions = agentPermissionsRaw ? JSON.parse(agentPermissionsRaw) : []
    } catch {
      agentPermissions = []
    }
    
    return {
      companyId: companyId ? parseInt(companyId) : null,
      companyKey: companyKey || null,
      agentName: agentName || null,
      agentRole: agentRole || 'agent',
      agentRoleName: agentRoleName || agentRole || 'Role',
      agentRoleId: agentRoleId ? parseInt(agentRoleId) : null,
      agentPermissions: Array.isArray(agentPermissions) ? agentPermissions : [],
      canAccessAdminWorkspace: canAccessAdminWorkspace === 'true',
      apiBaseUrl: import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000',
    }
  })

  const login = (companyId, companyKey, agentName, profile = {}) => {
    const normalizedId = typeof companyId === 'string' ? parseInt(companyId) : companyId
    const permissions = Array.isArray(profile.permissions) ? profile.permissions : []
    const role = profile.role || 'agent'
    const roleName = profile.role_name || role
    const roleId = profile.role_id || null
    const canAccessAdmin = !!profile.can_access_admin_workspace
    const newAuth = {
      companyId: normalizedId,
      companyKey,
      agentName,
      agentRole: role,
      agentRoleName: roleName,
      agentRoleId: roleId,
      agentPermissions: permissions,
      canAccessAdminWorkspace: canAccessAdmin,
      apiBaseUrl: import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000',
    }
    setAuth(newAuth)
    localStorage.setItem('companyId', normalizedId.toString())
    localStorage.setItem('companyKey', companyKey)
    localStorage.setItem('agentName', agentName)
    localStorage.setItem('agentRole', role)
    localStorage.setItem('agentRoleName', roleName)
    if (roleId) localStorage.setItem('agentRoleId', String(roleId))
    else localStorage.removeItem('agentRoleId')
    localStorage.setItem('agentPermissions', JSON.stringify(permissions))
    localStorage.setItem('canAccessAdminWorkspace', canAccessAdmin ? 'true' : 'false')
  }

  const logout = () => {
    setAuth({
      companyId: null,
      companyKey: null,
      agentName: null,
      agentRole: 'agent',
      agentRoleName: 'Role',
      agentRoleId: null,
      agentPermissions: [],
      canAccessAdminWorkspace: false,
      apiBaseUrl: import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000',
    })
    localStorage.removeItem('companyId')
    localStorage.removeItem('companyKey')
    localStorage.removeItem('agentName')
    localStorage.removeItem('agentRole')
    localStorage.removeItem('agentRoleName')
    localStorage.removeItem('agentRoleId')
    localStorage.removeItem('agentPermissions')
    localStorage.removeItem('canAccessAdminWorkspace')
  }

  return (
    <AuthContext.Provider value={{ ...auth, login, logout }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used within AuthProvider')
  }
  return context
}
