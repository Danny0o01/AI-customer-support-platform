import React, { useEffect, useMemo, useState } from 'react'
import Sidebar from '../components/Sidebar'
import { createAdminRoleModel, deactivateAdminRoleModel, getAdminRolesModel, getPermissionCatalog, updateAdminRoleModel } from '../lib/apiClient'

const emptyForm = {
  role_name: '',
  role_key: '',
  description: '',
  reports_to_role_id: '',
  manageable_role_ids: [],
  permissions: [],
}

function summarizePermissions(permissions = []) {
  if (!permissions.length) return 'No permissions'
  return permissions.slice(0, 3).join(', ') + (permissions.length > 3 ? ` (+${permissions.length - 3})` : '')
}

export default function PermissionsRolesPage() {
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [roles, setRoles] = useState([])
  const [permissionCatalog, setPermissionCatalog] = useState([])
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editingRole, setEditingRole] = useState(null)
  const [form, setForm] = useState(emptyForm)

  const permissionsByGroup = useMemo(() => {
    const groups = {}
    permissionCatalog.forEach((item) => {
      if (!groups[item.group]) groups[item.group] = []
      groups[item.group].push(item)
    })
    return groups
  }, [permissionCatalog])

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      const [rolesRes, catalogRes] = await Promise.all([
        getAdminRolesModel(false),
        getPermissionCatalog(),
      ])
      setRoles(rolesRes.data?.roles || [])
      setPermissionCatalog(catalogRes.data?.permissions || [])
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Failed to load roles')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const openCreate = () => {
    setEditingRole(null)
    setForm(emptyForm)
    setIsModalOpen(true)
  }

  const openEdit = (role) => {
    setEditingRole(role)
    setForm({
      role_name: role.role_name || '',
      role_key: role.role_key || '',
      description: role.description || '',
      reports_to_role_id: role.reports_to_role_id || '',
      manageable_role_ids: (role.manageable_roles || []).map((entry) => entry.role_id),
      permissions: role.permissions || [],
    })
    setIsModalOpen(true)
  }

  const togglePermission = (key) => {
    setForm((prev) => ({
      ...prev,
      permissions: prev.permissions.includes(key)
        ? prev.permissions.filter((item) => item !== key)
        : [...prev.permissions, key],
    }))
  }

  const toggleManageableRole = (roleId) => {
    setForm((prev) => ({
      ...prev,
      manageable_role_ids: prev.manageable_role_ids.includes(roleId)
        ? prev.manageable_role_ids.filter((id) => id !== roleId)
        : [...prev.manageable_role_ids, roleId],
    }))
  }

  const onSave = async () => {
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const payload = {
        role_name: form.role_name,
        role_key: form.role_key,
        description: form.description,
        reports_to_role_id: form.reports_to_role_id || null,
        manageable_role_ids: form.manageable_role_ids,
        permissions: form.permissions,
      }

      if (editingRole) {
        await updateAdminRoleModel(editingRole.id, payload)
        setNotice('Role updated.')
      } else {
        await createAdminRoleModel(payload)
        setNotice('Role created.')
      }

      setIsModalOpen(false)
      setForm(emptyForm)
      setEditingRole(null)
      await load()
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  const onDelete = async (role) => {
    if (!window.confirm(`Delete role "${role.role_name}"?`)) return
    setError('')
    setNotice('')
    try {
      await deactivateAdminRoleModel(role.id)
      setNotice('Role deleted.')
      await load()
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Delete failed')
    }
  }

  return (
    <div className="h-screen bg-gray-50 flex">
      <Sidebar currentFilter="admin-roles" />
      <div className="flex-1 p-8 overflow-auto">
        <div className="max-w-7xl mx-auto space-y-6">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h1 className="text-3xl font-bold text-gray-900">Roles & Permissions</h1>
              <p className="text-gray-600 mt-2">Company-level customizable role, hierarchy, and permission management.</p>
            </div>
            <button onClick={openCreate} className="px-4 py-2 bg-blue-600 text-white rounded-lg">+ Create Role</button>
          </div>

          {error ? <div className="px-4 py-3 rounded bg-red-50 text-red-700 text-sm">{error}</div> : null}
          {notice ? <div className="px-4 py-3 rounded bg-green-50 text-green-700 text-sm">{notice}</div> : null}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-white border border-gray-200 rounded-xl p-4">
              <div className="text-xs uppercase tracking-wide text-gray-500">Hierarchy model</div>
              <div className="mt-3 text-xl font-semibold text-blue-600">Custom</div>
            </div>
            <div className="bg-white border border-gray-200 rounded-xl p-4">
              <div className="text-xs uppercase tracking-wide text-gray-500">Role levels</div>
              <div className="mt-3 text-xl font-semibold text-gray-900">Any depth</div>
            </div>
            <div className="bg-white border border-gray-200 rounded-xl p-4">
              <div className="text-xs uppercase tracking-wide text-gray-500">Team setup</div>
              <div className="mt-3 text-xl font-semibold text-emerald-600">Multiple teams</div>
            </div>
          </div>

          <div className="bg-white border border-gray-200 rounded-xl overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-4 py-3 text-left font-medium text-gray-600">Role Name</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-600">Description</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-600">Permissions</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-600">Manageable Roles</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-600">Actions</th>
                </tr>
              </thead>
              <tbody>
                {!loading && roles.map((role) => (
                  <tr key={role.id} className="border-t border-gray-100">
                    <td className="px-4 py-3 text-gray-900 font-semibold">{role.role_name}</td>
                    <td className="px-4 py-3 text-gray-600">{role.description || '—'}</td>
                    <td className="px-4 py-3 text-gray-700">{summarizePermissions(role.permissions)}</td>
                    <td className="px-4 py-3 text-gray-700">{(role.manageable_roles || []).map((item) => item.role_name).join(', ') || 'none'}</td>
                    <td className="px-4 py-3">
                      <div className="flex gap-2">
                        <button onClick={() => openEdit(role)} className="px-3 py-1.5 rounded bg-blue-50 text-blue-700">Edit</button>
                        <button onClick={() => onDelete(role)} className="px-3 py-1.5 rounded bg-red-50 text-red-700 hover:bg-red-100">Delete</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!loading && roles.length === 0 ? <div className="p-6 text-sm text-gray-500">No roles configured.</div> : null}
          </div>
        </div>
      </div>

      {isModalOpen ? (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="w-full max-w-3xl bg-white rounded-xl shadow-xl border border-gray-200">
            <div className="px-6 py-4 border-b border-gray-200">
              <h2 className="text-xl font-bold text-gray-900">{editingRole ? 'Edit Role' : 'Create Role'}</h2>
            </div>

            <div className="p-6 space-y-4 max-h-[70vh] overflow-auto">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm text-gray-700 mb-1">Role Name</label>
                  <input value={form.role_name} onChange={(e) => setForm((prev) => ({ ...prev, role_name: e.target.value }))} className="w-full border border-gray-300 rounded-lg px-3 py-2" />
                </div>
                <div>
                  <label className="block text-sm text-gray-700 mb-1">Role Key</label>
                  <input value={form.role_key} onChange={(e) => setForm((prev) => ({ ...prev, role_key: e.target.value }))} className="w-full border border-gray-300 rounded-lg px-3 py-2" />
                </div>
              </div>

              <div>
                <label className="block text-sm text-gray-700 mb-1">Description</label>
                <input value={form.description} onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))} className="w-full border border-gray-300 rounded-lg px-3 py-2" />
              </div>

              <div>
                <label className="block text-sm text-gray-700 mb-1">Reports To (optional)</label>
                <select value={form.reports_to_role_id} onChange={(e) => setForm((prev) => ({ ...prev, reports_to_role_id: e.target.value }))} className="w-full border border-gray-300 rounded-lg px-3 py-2">
                  <option value="">No parent</option>
                  {roles.filter((r) => r.id !== editingRole?.id).map((role) => (
                    <option key={role.id} value={role.id}>{role.role_name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-sm text-gray-700 mb-2">Manageable Roles</label>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {roles.filter((r) => r.id !== editingRole?.id).map((role) => (
                    <label key={role.id} className="flex items-center gap-2 text-sm text-gray-700">
                      <input type="checkbox" checked={form.manageable_role_ids.includes(role.id)} onChange={() => toggleManageableRole(role.id)} />
                      <span>{role.role_name}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-sm text-gray-700 mb-2">Permissions</label>
                <div className="space-y-3">
                  {Object.entries(permissionsByGroup).map(([groupName, groupPermissions]) => (
                    <div key={groupName} className="border border-gray-200 rounded-lg p-3">
                      <div className="font-semibold text-gray-900 mb-2">{groupName}</div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                        {groupPermissions.map((permission) => (
                          <label key={permission.key} className="flex items-center gap-2 text-sm text-gray-700">
                            <input type="checkbox" checked={form.permissions.includes(permission.key)} onChange={() => togglePermission(permission.key)} />
                            <span>{permission.label}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-gray-200 flex justify-end gap-2">
              <button onClick={() => setIsModalOpen(false)} className="px-4 py-2 rounded border border-gray-300 text-gray-700">Cancel</button>
              <button disabled={saving} onClick={onSave} className="px-4 py-2 rounded bg-blue-600 text-white disabled:bg-gray-400">{saving ? 'Saving…' : 'Save'}</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
