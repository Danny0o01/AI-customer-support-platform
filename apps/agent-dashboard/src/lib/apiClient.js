import axios from 'axios'

const API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000'

let lastError = null

const apiClient = axios.create({
  baseURL: API_BASE,
  headers: {
    'Content-Type': 'application/json',
  },
})

// Attach company_id header for session/message requests
apiClient.interceptors.request.use((config) => {
  const companyId = localStorage.getItem('companyId')
  const agentName = localStorage.getItem('agentName')
  if (companyId) {
    // Parse to ensure it's numeric for X-Company-Id header
    config.headers['X-Company-Id'] = parseInt(companyId).toString()
  }
  if (agentName) {
    config.headers['X-Agent-Name'] = agentName
  }
  return config
})

// Error interceptor - capture detailed error info
apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status
    const data = error.response?.data
    const url = error.config?.url
    
    lastError = {
      status,
      message: data?.error || data?.message || error.message,
      url,
      timestamp: new Date().toISOString(),
      isTenantError: status === 403 || status === 401,
    }
    
    throw error
  }
)

export const getLastError = () => lastError

export const createSession = (companyId) =>
  apiClient.post('/api/sessions', { company_id: companyId })

export const getMessages = (sessionKey) =>
  apiClient.get(`/api/sessions/${sessionKey}/messages`)

export const sendMessage = (sessionKey, message) =>
  apiClient.post(`/api/sessions/${sessionKey}/messages`, message)

export const getKbArticles = (companyKey) =>
  apiClient.get(`/api/kb/articles?companyKey=${encodeURIComponent(companyKey)}`)

export const createKbArticle = (companyKey, article) =>
  apiClient.post(`/api/kb/articles?companyKey=${encodeURIComponent(companyKey)}`, article)

export const updateKbArticle = (id, companyKey, article) =>
  apiClient.put(`/api/kb/articles/${id}?companyKey=${encodeURIComponent(companyKey)}`, article)

export const deleteKbArticle = (id, companyKey) =>
  apiClient.delete(`/api/kb/articles/${id}?companyKey=${encodeURIComponent(companyKey)}`)

export const getAgentSessions = (status = 'open', limit = 50, offset = 0) =>
  apiClient.get(`/api/agent/sessions?status=${status}&limit=${limit}&offset=${offset}`)

export const getAgentSession = (sessionKey) =>
  apiClient.get(`/api/agent/sessions/${sessionKey}`)

export const updateSessionStatus = (sessionKey, status) =>
  apiClient.patch(`/api/agent/sessions/${sessionKey}/status`, { status })

export const takeoverSession = (sessionKey, agentName) =>
  apiClient.post(`/api/agent/sessions/${sessionKey}/takeover`, { agent_name: agentName })

export const getAgentReviews = (agentName) =>
  apiClient.get(`/api/agent/reviews?agent_name=${encodeURIComponent(agentName)}`)

export const getAgentProfile = (agentName) =>
  apiClient.get(`/api/agent/profile?agent_name=${encodeURIComponent(agentName)}`)

export const lookupAgentProfile = (companyId, companyKey, agentName) =>
  apiClient.get(`/api/agent/profile?agent_name=${encodeURIComponent(agentName)}`, {
    headers: {
      'X-Company-Id': String(companyId),
      'X-Company-Key': companyKey,
      'X-Agent-Name': agentName,
    },
  })

export const getAdminSettings = () =>
  apiClient.get('/api/admin/settings')

export const updateAdminSettings = (payload) =>
  apiClient.put('/api/admin/settings', payload)

export const getAdminAgents = () =>
  apiClient.get('/api/admin/agents')

export const getAdminTeams = () =>
  apiClient.get('/api/admin/teams')

export const getAdminHierarchy = () =>
  apiClient.get('/api/admin/hierarchy')

export const createAdminHierarchyNode = (payload) =>
  apiClient.post('/api/admin/hierarchy', payload)

export const updateAdminHierarchyNode = (nodeId, payload) =>
  apiClient.put(`/api/admin/hierarchy/${encodeURIComponent(nodeId)}`, payload)

export const deleteAdminHierarchyNode = (nodeId) =>
  apiClient.delete(`/api/admin/hierarchy/${encodeURIComponent(nodeId)}`)

export const createAdminTeam = (payload) =>
  apiClient.post('/api/admin/teams', payload)

export const updateAdminTeam = (teamId, payload) =>
  apiClient.put(`/api/admin/teams/${encodeURIComponent(teamId)}`, payload)

export const deleteAdminTeam = (teamId) =>
  apiClient.delete(`/api/admin/teams/${encodeURIComponent(teamId)}`)

export const createAdminAgent = (payload) =>
  apiClient.post('/api/admin/agents', payload)

export const updateAdminAgent = (agentId, payload) =>
  apiClient.put(`/api/admin/agents/${agentId}`, payload)

export const deactivateAdminAgent = (agentId) =>
  apiClient.delete(`/api/admin/agents/${agentId}`)

export const updateAdminAgentRole = (agentId, payload) =>
  apiClient.put(`/api/admin/agents/${agentId}/role`, payload)

export const getAdminAuditLog = (limit = 100) =>
  apiClient.get(`/api/admin/audit-log?limit=${limit}`)

export const getPermissionCatalog = () =>
  apiClient.get('/api/admin/permissions/catalog')

export const getAdminRolesModel = (includeInactive = false) =>
  apiClient.get(`/api/admin/roles?include_inactive=${includeInactive ? 'true' : 'false'}`)

export const createAdminRoleModel = (payload) =>
  apiClient.post('/api/admin/roles', payload)

export const updateAdminRoleModel = (roleId, payload) =>
  apiClient.put(`/api/admin/roles/${encodeURIComponent(roleId)}`, payload)

export const deactivateAdminRoleModel = (roleId) =>
  apiClient.delete(`/api/admin/roles/${encodeURIComponent(roleId)}`)

export const getAdminReviews = ({ scope = 'company', agentName = '', teamName = '', operationName = '' } = {}) => {
  const params = new URLSearchParams()
  if (scope) params.set('scope', scope)
  if (agentName) params.set('agent_name', agentName)
  if (teamName) params.set('team_name', teamName)
  if (operationName) params.set('operation_name', operationName)
  return apiClient.get(`/api/admin/reviews?${params.toString()}`)
}

