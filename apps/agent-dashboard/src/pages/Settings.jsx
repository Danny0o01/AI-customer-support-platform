import React, { useState } from 'react'
import Sidebar from '../components/Sidebar'
import { getLastError, getKbArticles, getMessages, createSession, sendMessage } from '../lib/apiClient'
import { useAuth } from '../context/AuthContext'
import { getDefaultTheme, getSavedTheme, saveDashboardTheme } from '../lib/theme'

export default function Settings() {
  const { agentName, companyId, companyKey, agentRoleName, agentRole } = useAuth()
  const lastError = getLastError()
  const [testKbStatus, setTestKbStatus] = useState(null)
  const [testMsgStatus, setTestMsgStatus] = useState(null)
  const [testLoading, setTestLoading] = useState(false)
  const [theme, setTheme] = useState(getSavedTheme())

  const handleThemeSave = (next) => {
    setTheme(next)
    saveDashboardTheme(next)
  }

  const handleTestKb = async () => {
    setTestLoading(true)
    try {
      const response = await getKbArticles(companyKey)
      const reqUrl = response?.config?.url || ''
      setTestKbStatus({ success: true, count: (response.data || []).length, url: reqUrl })
    } catch (err) {
      const url = err.config?.url || ''
      setTestKbStatus({ success: false, error: err.message, url })
    } finally {
      setTestLoading(false)
    }
  }

  const handleTestMessages = async () => {
    setTestLoading(true)
    try {
      if (!companyId) throw new Error('Company ID not available. Please login again.')
      
      // 1. Create a real session
      const sessionRes = await createSession(companyId)
      const sessionKey = sessionRes.data.session_key
      if (!sessionKey) throw new Error('Failed to create session: no session_key returned')
      
      // 2. Send a test message to the session
      await sendMessage(sessionKey, {
        sender: 'agent',
        role: 'agent',
        content: 'Test message from Settings - diagnostics check'
      })
      
      // 3. Load message history
      const historyRes = await getMessages(sessionKey)
      const messageCount = (historyRes.data || []).length
      
      setTestMsgStatus({ 
        success: true, 
        sessionKey, 
        messages: messageCount
      })
    } catch (err) {
      const url = err.config?.url || 'N/A'
      const status = err.response?.status || 'Unknown'
      setTestMsgStatus({ 
        success: false, 
        error: err.message,
        url,
        status
      })
    } finally {
      setTestLoading(false)
    }
  }

  return (
    <div className="h-screen bg-gray-50 flex">
      <Sidebar currentFilter="settings" />
      <div className="flex-1 p-8">
        <div className="max-w-2xl">
          <h1 className="text-3xl font-bold mb-6 text-gray-900">Settings</h1>

          <div className="bg-white rounded-lg shadow p-6 mb-6">
            <h2 className="text-xl font-semibold mb-4">Profile</h2>
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Agent Name</label>
                <div className="px-4 py-2 bg-gray-50 rounded border text-gray-700">{agentName}</div>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Role</label>
                <div className="px-4 py-2 bg-gray-50 rounded border text-gray-700">{agentRoleName || agentRole || 'Role'}</div>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Company ID</label>
                <div className="px-4 py-2 bg-gray-50 rounded border text-gray-700">{companyId}</div>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Company Key</label>
                <div className="flex gap-2 items-center">
                  <div className="px-4 py-2 bg-gray-50 rounded border text-gray-700 flex-1 font-mono text-sm">{companyKey || 'Not set'}</div>
                  <button
                    onClick={() => {
                      localStorage.removeItem('companyId')
                      localStorage.removeItem('companyKey')
                      localStorage.removeItem('agentName')
                      localStorage.removeItem('agentRole')
                      localStorage.removeItem('agentRoleName')
                      localStorage.removeItem('agentRoleId')
                      localStorage.removeItem('agentPermissions')
                      localStorage.removeItem('canAccessAdminWorkspace')
                      window.location.href = '/login'
                    }}
                    className="px-3 py-2 bg-gray-600 hover:bg-gray-700 text-white rounded text-sm font-medium"
                    title="Clear all auth and return to login"
                  >
                    Reset
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-lg shadow p-6 mb-6">
            <h2 className="text-xl font-semibold mb-1">Theme Settings</h2>
            <p className="text-sm text-gray-500 mb-4">These settings apply to the whole dashboard and persist after logout/login.</p>

            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Mode</label>
                <select
                  value={theme.mode}
                  onChange={(e) => handleThemeSave({ ...theme, mode: e.target.value })}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 bg-white"
                >
                  <option value="light">Light</option>
                  <option value="dark">Dark</option>
                  <option value="custom">Custom</option>
                </select>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="theme-color-block">
                  <label className="theme-color-label" htmlFor="theme-primary-color-picker">Primary Color</label>
                  <div className="theme-color-row">
                    <input
                      id="theme-primary-color-picker"
                      type="color"
                      value={theme.primary}
                      onChange={(e) => handleThemeSave({ ...theme, primary: e.target.value })}
                      className="theme-color-picker-input"
                    />
                    <label
                      htmlFor="theme-primary-color-picker"
                      className="theme-color-swatch"
                      style={{ backgroundColor: theme.primary }}
                      title="Pick primary color"
                    />
                    <input
                      value={theme.primary}
                      onChange={(e) => handleThemeSave({ ...theme, primary: e.target.value })}
                      className="theme-color-hex"
                    />
                  </div>
                </div>

                <div className="theme-color-block">
                  <label className="theme-color-label" htmlFor="theme-secondary-color-picker">Secondary Color</label>
                  <div className="theme-color-row">
                    <input
                      id="theme-secondary-color-picker"
                      type="color"
                      value={theme.secondary}
                      onChange={(e) => handleThemeSave({ ...theme, secondary: e.target.value })}
                      className="theme-color-picker-input"
                    />
                    <label
                      htmlFor="theme-secondary-color-picker"
                      className="theme-color-swatch"
                      style={{ backgroundColor: theme.secondary }}
                      title="Pick secondary color"
                    />
                    <input
                      value={theme.secondary}
                      onChange={(e) => handleThemeSave({ ...theme, secondary: e.target.value })}
                      className="theme-color-hex"
                    />
                  </div>
                </div>

                <div className="theme-color-block">
                  <label className="theme-color-label" htmlFor="theme-surface-color-picker">Background / Base Surface</label>
                  <div className="theme-color-row">
                    <input
                      id="theme-surface-color-picker"
                      type="color"
                      value={theme.baseSurface || '#f8fafc'}
                      onChange={(e) => handleThemeSave({ ...theme, baseSurface: e.target.value })}
                      className="theme-color-picker-input"
                    />
                    <label
                      htmlFor="theme-surface-color-picker"
                      className="theme-color-swatch"
                      style={{ backgroundColor: theme.baseSurface || '#f8fafc' }}
                      title="Pick base surface color"
                    />
                    <input
                      value={theme.baseSurface || '#f8fafc'}
                      onChange={(e) => handleThemeSave({ ...theme, baseSurface: e.target.value })}
                      className="theme-color-hex"
                    />
                  </div>
                </div>
              </div>

              <div className="border border-gray-200 rounded-lg p-4 bg-gray-50">
                <div className="text-xs uppercase text-gray-500 mb-2">Preview</div>
                <div className="flex items-center gap-3">
                  <div className="h-8 w-24 rounded" style={{ background: theme.primary }} />
                  <div className="h-8 w-24 rounded" style={{ background: theme.secondary }} />
                  <div className="h-8 w-24 rounded border" style={{ background: theme.baseSurface || '#f8fafc' }} />
                </div>
              </div>

              <div className="flex gap-2">
                <button
                  onClick={() => handleThemeSave(getDefaultTheme())}
                  className="px-4 py-2 border border-gray-300 rounded-lg text-sm font-medium hover:bg-gray-50"
                >
                  Reset to default
                </button>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-lg shadow p-6">
            <h2 className="text-xl font-semibold mb-4">Diagnostics</h2>
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  API Base URL
                </label>
                <div className="px-4 py-2 bg-gray-50 rounded border text-gray-700 font-mono text-sm">
                  {import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000'}
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Company Key Source</label>
                <div className="px-4 py-2 bg-gray-50 rounded border text-gray-700 font-mono text-sm">
                  {companyKey ? (localStorage.getItem('companyKey') === companyKey ? 'localStorage' : 'unknown') : 'Not set'}
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Auth Status
                </label>
                <div className="px-4 py-2 bg-gray-50 rounded border text-gray-700">
                  {companyId && companyKey ? '✅ Authenticated' : '❌ Not authenticated'}
                </div>
              </div>

              <div className="pt-4 border-t">
                <label className="block text-sm font-medium text-gray-700 mb-3">
                  API Tests
                </label>
                <div className="flex gap-2">
                  <button
                    onClick={handleTestKb}
                    disabled={testLoading}
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-400 text-white rounded-lg font-medium transition-colors"
                  >
                    {testLoading ? 'Testing...' : 'Test KB'}
                  </button>
                  <button
                    onClick={handleTestMessages}
                    disabled={testLoading}
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-400 text-white rounded-lg font-medium transition-colors"
                  >
                    {testLoading ? 'Testing...' : 'Test Messages'}
                  </button>
                </div>
                {testKbStatus && (
                  <div className={`mt-2 px-3 py-2 rounded text-sm ${testKbStatus.success ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700'}`}>
                    {testKbStatus.success ? `✅ KB OK (${testKbStatus.count} articles)` : `❌ KB Error: ${testKbStatus.error}`}
                  </div>
                )}
                {testMsgStatus && (
                  <div className={`mt-2 px-3 py-2 rounded text-sm ${testMsgStatus.success ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700'}`}>
                    {testMsgStatus.success ? (
                      <div>
                        <div>✅ Messages OK</div>
                        <div className="font-mono text-xs mt-1">Session: {testMsgStatus.sessionKey}</div>
                        <div className="font-mono text-xs">Message count: {testMsgStatus.messages}</div>
                      </div>
                    ) : (
                      <div>
                        <div>❌ Messages Error: {testMsgStatus.error}</div>
                        <div className="font-mono text-xs mt-1">Status: {testMsgStatus.status}</div>
                        <div className="font-mono text-xs">URL: {testMsgStatus.url}</div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {lastError && (
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Last API Error
                  </label>
                  <div className="px-4 py-2 bg-red-50 rounded border text-red-700 font-mono text-sm">
                    <div>Status: {lastError.status || 'Unknown'}</div>
                    <div>Message: {lastError.message}</div>
                    {lastError.isTenantError && (
                      <div className="text-sm text-yellow-800">Tenant error detected — verify Company ID in Settings.</div>
                    )}
                    <div>URL: {lastError.url}</div>
                    <div>Time: {lastError.timestamp}</div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
