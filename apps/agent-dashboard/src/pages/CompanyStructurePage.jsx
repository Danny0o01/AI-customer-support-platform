import React, { useEffect, useMemo, useState } from 'react'
import Sidebar from '../components/Sidebar'
import {
  createAdminHierarchyNode,
  deleteAdminHierarchyNode,
  getAdminAgents,
  getAdminHierarchy,
  updateAdminHierarchyNode,
} from '../lib/apiClient'

const NODE_TYPES = [
  { value: 'operation', label: 'Operation' },
  { value: 'department', label: 'Department' },
  { value: 'region', label: 'Region' },
  { value: 'branch', label: 'Branch' },
  { value: 'team', label: 'Team' },
  { value: 'pod', label: 'Pod' },
  { value: 'campaign', label: 'Campaign' },
]

export default function CompanyStructurePage() {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [nodes, setNodes] = useState([])
  const [agents, setAgents] = useState([])
  const [draft, setDraft] = useState({ name: '', node_type: 'team', parent_id: '' })
  const [editNodeId, setEditNodeId] = useState('')

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      const [hierarchyRes, agentsRes] = await Promise.all([
        getAdminHierarchy(),
        getAdminAgents(),
      ])
      setNodes(hierarchyRes.data?.hierarchy || [])
      setAgents(agentsRes.data?.agents || [])
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Failed to load structure')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const rootNodes = useMemo(() => nodes.filter((node) => !node.parent_id), [nodes])

  const getChildren = (parentId) =>
    nodes.filter((node) => Number(node.parent_id) === Number(parentId))

  const renderTree = (items, depth = 0) =>
    items.map((node) => {
      const children = getChildren(node.id)
      const leader = agents.find((agent) => Number(agent.id) === Number(node.leader_agent_id))
      const nodePeople = agents.filter(
        (agent) =>
          String(agent.team_id) === String(node.id) ||
          String(agent.ops_id) === String(node.id) ||
          String(agent.manager_id) === String(node.id)
      )

      return (
        <div key={node.id} className="space-y-2">
          <div
            className="flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2"
            style={{ marginLeft: depth * 18 }}
          >
            <div className="w-2 h-2 rounded-full" style={{ background: 'var(--app-primary)' }} />
            <div className="flex-1 min-w-0">
              <div className="font-medium text-gray-900 truncate">{node.name}</div>
              <div className="text-xs text-gray-500 uppercase tracking-wide">{node.node_type}</div>
            </div>
            <div className="text-right text-xs text-gray-500">
              <div>{nodePeople.length} people</div>
              {leader ? <div className="mt-1 text-blue-600">Leader: {leader.name}</div> : <div className="mt-1">No leader</div>}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setEditNodeId(node.id)}
                className="px-2 py-1 text-xs rounded border border-gray-300 bg-gray-50 text-gray-700"
              >
                Edit
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await deleteAdminHierarchyNode(node.id)
                    setNotice('Hierarchy node removed.')
                    await load()
                  } catch (err) {
                    setError(err.response?.data?.error || err.message || 'Failed to remove node')
                  }
                }}
                className="px-2 py-1 text-xs rounded border border-red-200 bg-red-50 text-red-700"
              >
                Remove
              </button>
            </div>
          </div>
          {children.length ? <div className="space-y-2">{renderTree(children, depth + 1)}</div> : null}
        </div>
      )
    })

  const onCreate = async (e) => {
    e.preventDefault()
    if (!draft.name.trim()) {
      setError('Node name is required.')
      return
    }

    try {
      await createAdminHierarchyNode({
        name: draft.name.trim(),
        node_type: draft.node_type,
        parent_id: draft.parent_id ? Number(draft.parent_id) : null,
        display_label: NODE_TYPES.find((t) => t.value === draft.node_type)?.label || draft.node_type,
      })
      setDraft({ name: '', node_type: 'team', parent_id: '' })
      setNotice('Hierarchy node created.')
      await load()
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Failed to create node')
    }
  }

  const onEdit = async (e) => {
    e.preventDefault()
    if (!editNodeId) return
    const payload = {
      name: nodes.find((node) => Number(node.id) === Number(editNodeId))?.name || '',
    }
    const form = new FormData(e.currentTarget)
    const name = String(form.get('name') || '').trim()
    const nodeType = String(form.get('node_type') || 'team')
    const parentId = form.get('parent_id') ? Number(form.get('parent_id')) : null
    const leaderAgentId = form.get('leader_agent_id') ? Number(form.get('leader_agent_id')) : null

    if (!name) {
      setError('Node name is required.')
      return
    }

    try {
      await updateAdminHierarchyNode(editNodeId, {
        name,
        node_type: nodeType,
        parent_id: parentId,
        leader_agent_id: leaderAgentId,
        display_label: NODE_TYPES.find((t) => t.value === nodeType)?.label || nodeType,
      })
      setEditNodeId('')
      setNotice('Hierarchy node updated.')
      await load()
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Failed to update node')
    }
  }

  const currentEditNode = nodes.find((node) => Number(node.id) === Number(editNodeId)) || null

  return (
    <div className="h-screen bg-gray-50 flex">
      <Sidebar currentFilter="admin-structure" />
      <div className="flex-1 p-8 overflow-auto">
        <div className="max-w-6xl mx-auto space-y-6">
          <div>
            <h1 className="text-3xl font-bold text-gray-900">Company Structure</h1>
            <p className="text-gray-600 mt-2">Create and organise your custom company hierarchy with parent/child relationships and leader assignment.</p>
          </div>

          {error ? <div className="px-4 py-3 rounded bg-red-50 text-red-700 text-sm">{error}</div> : null}
          {notice ? <div className="px-4 py-3 rounded bg-green-50 text-green-700 text-sm">{notice}</div> : null}

          <form onSubmit={onCreate} className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
            <div className="text-lg font-semibold text-gray-900">Add hierarchy node</div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <input
                value={draft.name}
                onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value }))}
                placeholder="Node name"
                className="border border-gray-300 rounded-lg px-3 py-2"
              />
              <select
                value={draft.node_type}
                onChange={(e) => setDraft((prev) => ({ ...prev, node_type: e.target.value }))}
                className="border border-gray-300 rounded-lg px-3 py-2"
              >
                {NODE_TYPES.map((type) => (
                  <option key={type.value} value={type.value}>{type.label}</option>
                ))}
              </select>
              <select
                value={draft.parent_id}
                onChange={(e) => setDraft((prev) => ({ ...prev, parent_id: e.target.value }))}
                className="border border-gray-300 rounded-lg px-3 py-2"
              >
                <option value="">Top level</option>
                {nodes.filter((node) => node.is_active !== false).map((node) => (
                  <option key={node.id} value={node.id}>{node.name}</option>
                ))}
              </select>
            </div>
            <button type="submit" className="px-4 py-2 bg-blue-600 text-white rounded-lg">Create Node</button>
          </form>

          {currentEditNode ? (
            <form onSubmit={onEdit} className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="text-lg font-semibold text-gray-900">Edit node: {currentEditNode.name}</div>
                <button type="button" onClick={() => setEditNodeId('')} className="px-2 py-1 text-xs rounded border border-gray-300 text-gray-700">Close</button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <input
                  defaultValue={currentEditNode.name}
                  name="name"
                  placeholder="Node name"
                  className="border border-gray-300 rounded-lg px-3 py-2"
                />
                <select
                  defaultValue={currentEditNode.node_type}
                  name="node_type"
                  className="border border-gray-300 rounded-lg px-3 py-2"
                >
                  {NODE_TYPES.map((type) => (
                    <option key={type.value} value={type.value}>{type.label}</option>
                  ))}
                </select>
                <select
                  defaultValue={currentEditNode.parent_id || ''}
                  name="parent_id"
                  className="border border-gray-300 rounded-lg px-3 py-2"
                >
                  <option value="">Top level</option>
                  {nodes
                    .filter((node) => Number(node.id) !== Number(currentEditNode.id) && node.is_active !== false)
                    .map((node) => (
                      <option key={node.id} value={node.id}>{node.name}</option>
                    ))}
                </select>
                <select
                  defaultValue={currentEditNode.leader_agent_id || ''}
                  name="leader_agent_id"
                  className="border border-gray-300 rounded-lg px-3 py-2"
                >
                  <option value="">No leader</option>
                  {agents.map((agent) => (
                    <option key={agent.id} value={agent.id}>{agent.name}</option>
                  ))}
                </select>
              </div>
              <button type="submit" className="px-4 py-2 bg-blue-600 text-white rounded-lg">Save Changes</button>
            </form>
          ) : null}

          <div className="bg-white border border-gray-200 rounded-xl p-5">
            {loading ? <div className="text-gray-600">Loading structure…</div> : null}
            {!loading && !nodes.length ? <div className="text-gray-500">No hierarchy nodes created yet.</div> : null}
            {!loading && nodes.length ? <div className="space-y-2">{renderTree(rootNodes)}</div> : null}
          </div>
        </div>
      </div>
    </div>
  )
}
