import React, { useEffect, useState } from 'react'
import Sidebar from '../components/Sidebar'
import { getAdminAuditLog } from '../lib/apiClient'

export default function AuditLogsPage() {
  const [logs, setLogs] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    const load = async () => {
      setLoading(true)
      setError('')
      try {
        const res = await getAdminAuditLog(200)
        setLogs(res.data?.logs || [])
      } catch (err) {
        setError(err.response?.data?.error || err.message || 'Failed to load audit logs')
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [])

  return (
    <div className="h-screen bg-gray-50 flex">
      <Sidebar currentFilter="admin-audit" />
      <div className="flex-1 p-8 overflow-auto">
        <div className="max-w-7xl mx-auto space-y-6">
          <div>
            <h1 className="text-3xl font-bold text-gray-900">Audit Logs</h1>
            <p className="text-gray-600 mt-2">Dedicated viewer for company admin activity and settings changes.</p>
          </div>

          {error ? <div className="px-4 py-3 rounded bg-red-50 text-red-700 text-sm">{error}</div> : null}

          <div className="bg-white border border-gray-200 rounded-xl overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-4 py-3 text-left font-medium text-gray-600">Time</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-600">Actor</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-600">Action</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-600">Resource</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-600">IP</th>
                </tr>
              </thead>
              <tbody>
                {!loading && logs.map((log) => (
                  <tr key={log.id} className="border-t border-gray-100">
                    <td className="px-4 py-3 text-gray-700">{new Date(log.created_at).toLocaleString()}</td>
                    <td className="px-4 py-3 text-gray-900">{log.actor_name || `Agent #${log.actor_agent_id || 'system'}`}</td>
                    <td className="px-4 py-3 text-gray-700 font-medium">{log.action}</td>
                    <td className="px-4 py-3 text-gray-700">{log.resource_type}{log.resource_id ? `:${log.resource_id}` : ''}</td>
                    <td className="px-4 py-3 text-gray-600 font-mono text-xs">{log.ip_address || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!loading && logs.length === 0 ? <div className="p-6 text-sm text-gray-500">No audit records yet.</div> : null}
          </div>
        </div>
      </div>
    </div>
  )
}
