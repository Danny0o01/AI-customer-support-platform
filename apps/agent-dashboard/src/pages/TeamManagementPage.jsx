import React, { useEffect, useMemo, useState } from 'react'
import Sidebar from '../components/Sidebar'
import { createAdminAgent, deactivateAdminAgent, getAdminAgents, getAdminHierarchy, getAdminRolesModel, updateAdminAgent } from '../lib/apiClient'

const emptyForm = { name: '', email: '', role_id: '', ops_id: '', team_id: '', team_name: '' }

export default function TeamManagementPage() {
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [agents, setAgents] = useState([])
  const [form, setForm] = useState(emptyForm)
  const [roles, setRoles] = useState([])
  const [hierarchy, setHierarchy] = useState([])
  const [currentAgent, setCurrentAgent] = useState(null)
  const [search, setSearch] = useState('')
  const [teamFilter, setTeamFilter] = useState('all')
  const [roleFilter, setRoleFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')

  const permissionsRaw = localStorage.getItem('agentPermissions')
  let permissions = []
  try {
    permissions = permissionsRaw ? JSON.parse(permissionsRaw) : []
  } catch {
    permissions = []
  }

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      const [agentsRes, rolesRes, hierarchyRes] = await Promise.all([
        getAdminAgents(),
        getAdminRolesModel(false),
        getAdminHierarchy(),
      ])
      setAgents(agentsRes.data?.agents || [])
      setCurrentAgent(agentsRes.data?.current_agent || null)
      setRoles(rolesRes.data?.roles || [])
      setHierarchy(hierarchyRes.data?.hierarchy || [])
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Failed to load team')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const currentRoleModel = roles.find((r) => Number(r.id) === Number(currentAgent?.role_id))
  const manageableRoleIds = Array.isArray(currentRoleModel?.manageable_roles)
    ? currentRoleModel.manageable_roles.map((entry) => Number(entry.role_id))
    : []
  const canEdit = permissions.includes('can_manage_agents') && manageableRoleIds.length > 0

  const canManageRole = (targetRoleId) => {
    if (!targetRoleId) return false
    return manageableRoleIds.includes(Number(targetRoleId))
  }

  const assignableRoleOptions = roles
    .filter((r) => canManageRole(r.id))

  useEffect(() => {
    if (!assignableRoleOptions.length) return
    if (!assignableRoleOptions.some((r) => Number(r.id) === Number(form.role_id))) {
      setForm((prev) => ({ ...prev, role_id: assignableRoleOptions[0].id }))
    }
  }, [assignableRoleOptions, form.role_id])

  const operationOptions = useMemo(
    () => (hierarchy || []).filter((node) => (node.node_type === 'operation' || (!node.parent_id && node.node_type !== 'team')) && node.is_active !== false),
    [hierarchy]
  )

  const teamOptions = useMemo(() => {
    if (!form.ops_id) return []
    return (hierarchy || []).filter(
      (node) => Number(node.parent_id) === Number(form.ops_id) && ['team', 'department', 'region', 'branch', 'pod', 'campaign'].includes(node.node_type)
    )
  }, [form.ops_id, hierarchy])

  const teamNameOptions = Array.from(new Set([
    ...(hierarchy || [])
      .filter((node) => ['team', 'department', 'region', 'branch', 'pod', 'campaign'].includes(node.node_type))
      .map((node) => node.name),
    ...(agents || []).map((agent) => agent.team_name).filter(Boolean),
  ]))
  const filteredAgents = (agents || []).filter((agent) => {
    const haystack = `${agent.name || ''} ${agent.email || ''} ${agent.team_name || ''}`.toLowerCase()
    const matchesSearch = !search || haystack.includes(search.toLowerCase())
    const matchesTeam = teamFilter === 'all' || (agent.team_name || '') === teamFilter
    const matchesRole = roleFilter === 'all' || String(agent.role_id) === String(roleFilter)
    const matchesStatus = statusFilter === 'all' || (statusFilter === 'active' ? !!agent.is_active : !agent.is_active)
    return matchesSearch && matchesTeam && matchesRole && matchesStatus
  })

  const activeCount = agents.filter((agent) => agent.is_active).length
  const teamCount = teamNameOptions.length
  const managerCount = agents.filter((agent) => String(agent.role_id) === String(currentAgent?.role_id)).length

  const onCreate = async (e) => {
    e.preventDefault()
    if (!canEdit) return
    const selectedTeam = hierarchy.find((node) => Number(node.id) === Number(form.team_id))
    if (!selectedTeam) {
      setError('Select the correct team inside the operation before creating the agent.')
      return
    }
    setSaving(true)
    setMessage('')
    setError('')
    try {
      await createAdminAgent({
        ...form,
        role_id: Number(form.role_id),
        ops_id: form.ops_id ? Number(form.ops_id) : null,
        team_id: selectedTeam.id,
        team_name: selectedTeam.name,
      })
      setForm(emptyForm)
      setMessage('Team member created.')
      await load()
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Create failed')
    } finally {
      setSaving(false)
    }
  }

  const updateField = async (agentId, payload) => {
    if (!canEdit) return
    setError('')
    setMessage('')
    try {
      await updateAdminAgent(agentId, payload)
      setMessage('Team member updated.')
      await load()
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Update failed')
    }
  }

  const handleTeamSelection = (nextTeamId, nextOperationId) => {
    const selectedTeam = hierarchy.find((node) => Number(node.id) === Number(nextTeamId))
    setForm((prev) => ({
      ...prev,
      ops_id: nextOperationId ? String(nextOperationId) : prev.ops_id,
      team_id: nextTeamId ? String(nextTeamId) : '',
      team_name: selectedTeam ? selectedTeam.name : '',
    }))
  }

  const deactivate = async (agentId) => {
    if (!canEdit) return
    if (!window.confirm('Deactivate this user?')) return
    try {
      await deactivateAdminAgent(agentId)
      setMessage('Team member deactivated.')
      await load()
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Deactivate failed')
    }
  }

  return (
    <div className="h-screen bg-gray-50 flex">
      <Sidebar currentFilter="admin-team" />
      <div className="flex-1 p-8 overflow-auto">
        <div className="max-w-6xl mx-auto space-y-6">
          <div>
            <h1 className="text-3xl font-bold text-gray-900">Team Management</h1>
            <p className="text-gray-600 mt-2">Manage users, roles, and team membership in a dedicated workspace page.</p>
          </div>

          {error ? <div className="px-4 py-3 rounded bg-red-50 text-red-700 text-sm">{error}</div> : null}
          {message ? <div className="px-4 py-3 rounded bg-green-50 text-green-700 text-sm">{message}</div> : null}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-white border border-gray-200 rounded-xl p-4">
              <div className="text-xs uppercase tracking-wide text-gray-500">Total people</div>
              <div className="mt-3 text-3xl font-semibold text-gray-900">{agents.length}</div>
            </div>
            <div className="bg-white border border-gray-200 rounded-xl p-4">
              <div className="text-xs uppercase tracking-wide text-gray-500">Active agents</div>
              <div className="mt-3 text-3xl font-semibold text-emerald-600">{activeCount}</div>
            </div>
            <div className="bg-white border border-gray-200 rounded-xl p-4">
              <div className="text-xs uppercase tracking-wide text-gray-500">Teams in scope</div>
              <div className="mt-3 text-3xl font-semibold text-blue-600">{teamCount}</div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <form onSubmit={onCreate} className="bg-white border border-gray-200 rounded-xl p-5">
              <div className="text-lg font-semibold text-gray-900 mb-4">Add User</div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Full name" className="border border-gray-300 rounded-lg px-3 py-2" disabled={!canEdit || saving} />
                <input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="Email" className="border border-gray-300 rounded-lg px-3 py-2 md:col-span-2" disabled={!canEdit || saving} />
                <select value={form.role_id} onChange={(e) => setForm({ ...form, role_id: Number(e.target.value) })} className="border border-gray-300 rounded-lg px-3 py-2 md:col-span-2" disabled={!canEdit || saving}>
                  {assignableRoleOptions.map((roleOption) => (
                    <option key={roleOption.id} value={roleOption.id}>{roleOption.role_name}</option>
                  ))}
                </select>
              </div>
              <button disabled={!canEdit || saving} className="mt-4 px-4 py-2 bg-blue-600 text-white rounded-lg disabled:bg-gray-400">{saving ? 'Saving…' : 'Create User'}</button>
            </form>

            <div className="bg-white border border-gray-200 rounded-xl p-5">
              <div className="text-lg font-semibold text-gray-900 mb-4">Company hierarchy</div>
              <div className="space-y-3">
                <select
                  value={form.ops_id}
                  onChange={(e) => {
                    const nextOperationId = e.target.value
                    setForm((prev) => ({ ...prev, ops_id: nextOperationId, team_id: '', team_name: '' }))
                  }}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2"
                  disabled={!canEdit || saving}
                >
                  <option value="">Select operation</option>
                  {operationOptions.map((operation) => (
                    <option key={operation.id} value={operation.id}>{operation.name}</option>
                  ))}
                </select>
                <select
                  value={form.team_id}
                  onChange={(e) => handleTeamSelection(e.target.value, form.ops_id || '')}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2"
                  disabled={!canEdit || saving || !form.ops_id}
                >
                  <option value="">Select team inside operation</option>
                  {teamOptions.map((team) => (
                    <option key={team.id} value={team.id}>{team.name}</option>
                  ))}
                </select>
              </div>
              {!operationOptions.length ? <div className="mt-3 text-sm text-gray-500">Create the company hierarchy before assigning users to teams.</div> : null}
            </div>
          </div>

          <div className="bg-white border border-gray-200 rounded-xl p-4">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search people..." className="border border-gray-300 rounded-lg px-3 py-2" />
              <select value={teamFilter} onChange={(e) => setTeamFilter(e.target.value)} className="border border-gray-300 rounded-lg px-3 py-2">
                <option value="all">All teams</option>
                {teamNameOptions.map((teamName) => (
                  <option key={teamName} value={teamName}>{teamName}</option>
                ))}
              </select>
              <select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} className="border border-gray-300 rounded-lg px-3 py-2">
                <option value="all">All roles</option>
                {roles.map((role) => (
                  <option key={role.id} value={role.id}>{role.role_name}</option>
                ))}
              </select>
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="border border-gray-300 rounded-lg px-3 py-2">
                <option value="all">All status</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
          </div>

          <div className="bg-white border border-gray-200 rounded-xl overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-4 py-3 text-left font-medium text-gray-600">Name</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-600">Email</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-600">Team</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-600">Role</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-600">Status</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-600">Actions</th>
                </tr>
              </thead>
              <tbody>
                {!loading && filteredAgents.map((agent) => (
                  <tr key={agent.id} className="border-t border-gray-100">
                    <td className="px-4 py-3 text-gray-900">{agent.name}</td>
                    <td className="px-4 py-3 text-gray-600">{agent.email || '—'}</td>
                    <td className="px-4 py-3">
                      <select
                        value={agent.team_id || ''}
                        disabled={!canManageRole(agent.role_id)}
                        onChange={async (e) => {
                          const nextTeamId = e.target.value
                          const selectedTeam = hierarchy.find((node) => Number(node.id) === Number(nextTeamId))
                          const nextPayload = {
                            team_id: nextTeamId ? Number(nextTeamId) : null,
                            team_name: selectedTeam ? selectedTeam.name : null,
                            ops_id: selectedTeam && selectedTeam.parent_id ? Number(selectedTeam.parent_id) : null,
                          }
                          await updateField(agent.id, nextPayload)
                        }}
                        className="border border-gray-300 rounded px-2 py-1 w-40 disabled:bg-gray-50"
                      >
                        <option value="">No team</option>
                        {hierarchy
                          .filter((node) => ['team', 'department', 'region', 'branch', 'pod', 'campaign'].includes(node.node_type))
                          .map((node) => (
                            <option key={node.id} value={node.id}>{node.name}</option>
                          ))}
                      </select>
                    </td>
                    <td className="px-4 py-3">
                      <select value={agent.role_id || ''} disabled={!canManageRole(agent.role_id)} onChange={(e) => updateField(agent.id, { role_id: Number(e.target.value) })} className="border border-gray-300 rounded px-2 py-1 capitalize disabled:bg-gray-50">
                        {assignableRoleOptions.map((roleOption) => (
                          <option key={roleOption.id} value={roleOption.id}>{roleOption.role_name}</option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-1 rounded-full text-xs font-medium ${agent.is_active ? 'bg-green-50 text-green-700' : 'bg-gray-100 text-gray-600'}`}>{agent.is_active ? 'active' : 'inactive'}</span>
                    </td>
                    <td className="px-4 py-3">
                      <button disabled={!canManageRole(agent.role_id) || !agent.is_active} onClick={() => deactivate(agent.id)} className="px-3 py-1.5 text-sm bg-red-50 text-red-700 rounded disabled:bg-gray-100 disabled:text-gray-400">Deactivate</button>
                    </td>
                  </tr>
                ))}
                {!loading && filteredAgents.length === 0 ? (
                  <tr>
                    <td colSpan="6" className="px-4 py-6 text-center text-gray-500">No people match the current filters.</td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  )
}
