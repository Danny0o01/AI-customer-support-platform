import React, { useEffect, useState } from 'react'
import Sidebar from '../components/Sidebar'
import { getAdminSettings, updateAdminSettings } from '../lib/apiClient'

export default function CompanySettingsPage() {
  const [settings, setSettings] = useState(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const permissionsRaw = localStorage.getItem('agentPermissions')
  let permissions = []
  try {
    permissions = permissionsRaw ? JSON.parse(permissionsRaw) : []
  } catch {
    permissions = []
  }
  const canEdit = permissions.includes('can_manage_company_settings')

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      const res = await getAdminSettings()
      setSettings(res.data?.settings || null)
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Failed to load settings')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const onChange = (key, value) => {
    setNotice('')
    setSettings((prev) => ({ ...(prev || {}), [key]: value }))
  }

  const onSave = async () => {
    if (!canEdit || !settings) return
    setSaving(true)
    setError('')
    setNotice('')
    try {
      let escalationRulesPayload = settings.escalation_rules || {}
      if (typeof escalationRulesPayload === 'string') {
        try {
          escalationRulesPayload = JSON.parse(escalationRulesPayload)
        } catch {
          escalationRulesPayload = {}
        }
      }
      const res = await updateAdminSettings({
        support_email: settings.support_email,
        support_phone: settings.support_phone,
        widget_theme_color: settings.widget_theme_color,
        widget_position: settings.widget_position,
        widget_welcome_title: settings.widget_welcome_title,
        widget_welcome_message: settings.widget_welcome_message,
        max_active_chats_per_agent: Number(settings.max_active_chats_per_agent || 5),
        max_pending_escalations_per_agent: Number(settings.max_pending_escalations_per_agent || 5),
        routing_strategy: settings.routing_strategy || 'round_robin',
        escalation_rules: escalationRulesPayload,
      })
      setSettings(res.data?.settings || settings)
      setNotice('Company settings saved.')
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  const activeChatLimit = Number(settings?.max_active_chats_per_agent || 5)
  const routingLabel = settings?.routing_strategy || 'round_robin'

  return (
    <div className="h-screen bg-gray-50 flex">
      <Sidebar currentFilter="admin-company" />
      <div className="flex-1 p-8 overflow-auto">
        <div className="max-w-4xl mx-auto space-y-6">
          <div>
            <h1 className="text-3xl font-bold text-gray-900">Company Settings</h1>
            <p className="text-gray-600 mt-2">Dedicated page for company-level operational settings.</p>
          </div>

          {error ? <div className="px-4 py-3 rounded bg-red-50 text-red-700 text-sm">{error}</div> : null}
          {notice ? <div className="px-4 py-3 rounded bg-green-50 text-green-700 text-sm">{notice}</div> : null}

          {!loading && settings ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="bg-white border border-gray-200 rounded-xl p-4">
                <div className="text-xs uppercase tracking-wide text-gray-500">Workload cap</div>
                <div className="mt-3 text-3xl font-semibold text-gray-900">{activeChatLimit}</div>
              </div>
              <div className="bg-white border border-gray-200 rounded-xl p-4">
                <div className="text-xs uppercase tracking-wide text-gray-500">Routing</div>
                <div className="mt-3 text-xl font-semibold text-blue-600 capitalize">{routingLabel}</div>
              </div>
              <div className="bg-white border border-gray-200 rounded-xl p-4">
                <div className="text-xs uppercase tracking-wide text-gray-500">Widget position</div>
                <div className="mt-3 text-xl font-semibold text-emerald-600">{settings.widget_position || 'bottom-right'}</div>
              </div>
            </div>
          ) : null}

          <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
            {loading ? <div className="text-gray-600">Loading…</div> : null}
            {!loading && settings ? (
              <>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Support Email</label>
                    <input value={settings.support_email || ''} onChange={(e) => onChange('support_email', e.target.value)} disabled={!canEdit || saving} className="w-full border border-gray-300 rounded-lg px-3 py-2 disabled:bg-gray-50" />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Support Phone</label>
                    <input value={settings.support_phone || ''} onChange={(e) => onChange('support_phone', e.target.value)} disabled={!canEdit || saving} className="w-full border border-gray-300 rounded-lg px-3 py-2 disabled:bg-gray-50" />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Widget Theme Color</label>
                    <input value={settings.widget_theme_color || '#3B82F6'} onChange={(e) => onChange('widget_theme_color', e.target.value)} disabled={!canEdit || saving} className="w-full border border-gray-300 rounded-lg px-3 py-2 disabled:bg-gray-50 font-mono" />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Widget Position</label>
                    <select value={settings.widget_position || 'bottom-right'} onChange={(e) => onChange('widget_position', e.target.value)} disabled={!canEdit || saving} className="w-full border border-gray-300 rounded-lg px-3 py-2 disabled:bg-gray-50">
                      <option value="bottom-right">bottom-right</option>
                      <option value="bottom-left">bottom-left</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Widget Title</label>
                    <input value={settings.widget_welcome_title || ''} onChange={(e) => onChange('widget_welcome_title', e.target.value)} disabled={!canEdit || saving} className="w-full border border-gray-300 rounded-lg px-3 py-2 disabled:bg-gray-50" />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Max Active Chats / Agent</label>
                    <input type="number" min="1" max="100" value={settings.max_active_chats_per_agent || 5} onChange={(e) => onChange('max_active_chats_per_agent', e.target.value)} disabled={!canEdit || saving} className="w-full border border-gray-300 rounded-lg px-3 py-2 disabled:bg-gray-50" />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Max Pending Escalations / Agent</label>
                    <input type="number" min="1" max="100" value={settings.max_pending_escalations_per_agent || 5} onChange={(e) => onChange('max_pending_escalations_per_agent', e.target.value)} disabled={!canEdit || saving} className="w-full border border-gray-300 rounded-lg px-3 py-2 disabled:bg-gray-50" />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Routing Strategy</label>
                    <select value={settings.routing_strategy || 'round_robin'} onChange={(e) => onChange('routing_strategy', e.target.value)} disabled={!canEdit || saving} className="w-full border border-gray-300 rounded-lg px-3 py-2 disabled:bg-gray-50">
                      <option value="round_robin">round_robin</option>
                      <option value="least_busy">least_busy</option>
                      <option value="manual">manual</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Widget Welcome Message</label>
                  <textarea rows={3} value={settings.widget_welcome_message || ''} onChange={(e) => onChange('widget_welcome_message', e.target.value)} disabled={!canEdit || saving} className="w-full border border-gray-300 rounded-lg px-3 py-2 disabled:bg-gray-50" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Escalation Rules (JSON)</label>
                  <textarea
                    rows={4}
                    value={typeof settings.escalation_rules === 'string' ? settings.escalation_rules : JSON.stringify(settings.escalation_rules || {}, null, 2)}
                    onChange={(e) => {
                      const raw = e.target.value
                      try {
                        const parsed = JSON.parse(raw)
                        onChange('escalation_rules', parsed)
                      } catch {
                        onChange('escalation_rules', raw)
                      }
                    }}
                    disabled={!canEdit || saving}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 disabled:bg-gray-50 font-mono text-xs"
                  />
                </div>
              </>
            ) : null}
            <button disabled={!canEdit || saving || !settings} onClick={onSave} className="px-4 py-2 bg-blue-600 text-white rounded-lg disabled:bg-gray-400">{saving ? 'Saving…' : 'Save Company Settings'}</button>
          </div>
        </div>
      </div>
    </div>
  )
}
