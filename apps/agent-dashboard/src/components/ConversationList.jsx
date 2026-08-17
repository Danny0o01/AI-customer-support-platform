import React, { useState, useEffect } from 'react'
import { Search, Plus } from 'lucide-react'
import clsx from 'clsx'
import { createSession, getAgentSessions } from '../lib/apiClient'
import { getSavedTheme } from '../lib/theme'

export default function ConversationList({
  filter = 'open',
  onSelectSession,
  selectedSession,
}) {
  const [searchTerm, setSearchTerm] = useState('')
  const [sessions, setSessions] = useState([])
  const [loading, setLoading] = useState(true)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState('')
  const [themeMode, setThemeMode] = useState(getSavedTheme().mode)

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

  // Load sessions when filter changes
  useEffect(() => {
    loadSessions()
  }, [filter])

  useEffect(() => {
    const onSessionUpdated = () => {
      loadSessions()
    }

    window.addEventListener('agent-session-updated', onSessionUpdated)
    return () => window.removeEventListener('agent-session-updated', onSessionUpdated)
  }, [filter])

  const loadSessions = async () => {
    setLoading(true)
    setError('')
    try {
      const response = await getAgentSessions(filter)
      const formattedSessions = response.data.map(session => ({
        id: session.id,
        session_key: session.session_key,
        label: `Session ${session.session_key.slice(-6)}`,
        last_message: session.last_message_preview || 'No messages yet',
        timestamp: session.last_message_at
          ? new Date(session.last_message_at).toLocaleTimeString()
          : new Date(session.created_at).toLocaleTimeString(),
        status: session.status,
        ai_confidence: session.ai_confidence_last,
        escalation_reason: session.escalation_reason_last,
        kb_sources: session.kb_sources_last,
        isMock: false,
      }))
      setSessions(formattedSessions)
    } catch (err) {
      const status = err.response?.status
      const errorMsg = status === 403
        ? 'Session access denied (403): Check your Company ID in Settings > Diagnostics.'
        : status === 401
        ? 'Authentication failed (401): Please login again.'
        : 'Failed to load sessions'
      setError(errorMsg)
      console.error('Load sessions error:', err.message)
      setSessions([])
    } finally {
      setLoading(false)
    }
  }

  const handleCreateSession = async () => {
    const companyId = localStorage.getItem('companyId')
    if (!companyId) {
      alert('Please login first')
      return
    }

    setCreating(true)
    try {
      const response = await createSession(companyId)
      const newSession = {
        id: `real_${Date.now()}`,
        session_key: response.data.session_key,
        label: `Session ${response.data.session_key.slice(-6)}`,
        last_message: 'Session started',
        timestamp: new Date().toLocaleTimeString(),
        status: 'open',
        ai_confidence: 0.0,
        isMock: false,
      }
      setSessions(prev => [newSession, ...prev])
      onSelectSession(newSession)
    } catch (err) {
      alert('Failed to create session. Check if backend is running.')
      console.error('Create session error:', err.message)
    } finally {
      setCreating(false)
    }
  }

  // Filter by search term
  const filteredSessions = sessions.filter((s) => {
    if (searchTerm) {
      return (
        s.label.toLowerCase().includes(searchTerm.toLowerCase()) ||
        s.last_message.toLowerCase().includes(searchTerm.toLowerCase())
      )
    }
    return true
  })

  return (
    <div className={clsx('w-80 flex flex-col h-screen', isDark ? 'bg-slate-900 text-slate-100 border-r border-slate-700' : 'bg-white text-gray-900 border-r border-gray-200')}>
      {/* Header */}
      <div className={clsx('p-4 sticky top-0 z-10', isDark ? 'border-b border-slate-700 bg-slate-900' : 'border-b border-gray-200 bg-white')}>
        <div className="flex items-center justify-between mb-3">
          <h3 className={clsx('text-lg font-bold', isDark ? 'text-white' : 'text-gray-900')}>Conversations</h3>
          <button
            onClick={handleCreateSession}
            disabled={creating}
            className="bg-blue-600 hover:bg-blue-700 disabled:bg-gray-400 text-white px-3 py-1 rounded text-sm flex items-center gap-1 transition-colors"
          >
            {creating ? '...' : <Plus size={14} />}
            {creating ? 'Creating...' : 'New'}
          </button>
        </div>
        <div className="relative">
          <Search
            size={18}
            className={clsx('absolute left-3 top-2.5', isDark ? 'text-slate-500' : 'text-gray-400')}
          />
          <input
            type="text"
            placeholder="Search..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className={clsx('w-full pl-10 pr-3 py-2 text-sm rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none', isDark ? 'bg-slate-800 border-slate-600 text-slate-100' : 'border border-gray-300 bg-white text-gray-900')}
          />
        </div>
      </div>

      {/* Session list */}
      <div className="flex-1 overflow-auto">
        {loading ? (
          <div className="p-8 text-center">
            <div className="text-4xl mb-2">⏳</div>
            <div className={clsx('text-sm', isDark ? 'text-slate-400' : 'text-gray-600')}>Loading conversations...</div>
          </div>
        ) : error ? (
          <div className="p-8 text-center">
            <div className="text-4xl mb-2">❌</div>
            <div className={clsx('text-sm', isDark ? 'text-slate-400' : 'text-gray-600')}>{error}</div>
            <button
              onClick={loadSessions}
              className={clsx('mt-2 text-sm underline', isDark ? 'text-blue-400 hover:text-blue-300' : 'text-blue-600 hover:text-blue-700')}
            >
              Try again
            </button>
          </div>
        ) : filteredSessions.length === 0 ? (
          <div className="p-8 text-center">
            <div className="text-4xl mb-2">🔍</div>
            <div className={clsx('text-sm', isDark ? 'text-slate-400' : 'text-gray-600')}>No conversations found</div>
          </div>
        ) : (
          filteredSessions.map((session) => (
            <div
              key={session.id}
              onClick={() => onSelectSession(session)}
              className={clsx(
                'p-4 cursor-pointer transition-colors border-b',
                selectedSession?.id === session.id
                  ? isDark ? 'bg-slate-800 border-l-4 border-l-blue-400 border-b-slate-700' : 'bg-blue-50 border-l-4 border-l-blue-500 border-b-gray-100'
                  : isDark ? 'hover:bg-slate-800 border-b-slate-700' : 'hover:bg-gray-50 border-b-gray-100'
              )}
            >
              <div className="flex gap-3">
                {/* Avatar */}
                <div className="w-10 h-10 bg-gradient-to-br from-blue-400 to-blue-600 rounded-full flex items-center justify-center text-white font-semibold text-sm flex-shrink-0">
                  {session.label[0]}
                </div>

                {/* Content */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-start justify-between">
                    <div className={clsx('font-semibold truncate flex items-center gap-2', isDark ? 'text-white' : 'text-gray-900')}>
                      {session.label}
                    </div>
                    <div className={clsx('text-xs ml-2 flex-shrink-0', isDark ? 'text-slate-400' : 'text-gray-500')}>
                      {session.timestamp}
                    </div>
                  </div>

                  <div className={clsx('text-sm truncate mt-1', isDark ? 'text-slate-300' : 'text-gray-600')}>
                    {session.last_message}
                  </div>

                  {/* Status badges */}
                  <div className="flex gap-2 mt-2 flex-wrap">
                    {session.ai_confidence !== null && session.ai_confidence !== undefined && (
                      <div
                        className={clsx(
                          'text-xs px-2 py-1 rounded-full font-medium',
                          session.ai_confidence > 0.7
                            ? 'bg-green-100 text-green-700'
                            : session.ai_confidence > 0.4
                            ? 'bg-yellow-100 text-yellow-700'
                            : 'bg-red-100 text-red-700'
                        )}
                      >
                        AI {Math.round(session.ai_confidence * 100)}%
                      </div>
                    )}

                    {session.status === 'escalated' && (
                      <div className="text-xs bg-orange-100 text-orange-700 px-2 py-1 rounded-full font-medium">
                        Escalated
                      </div>
                    )}

                    {session.status === 'resolved' && (
                      <div className="text-xs bg-green-100 text-green-700 px-2 py-1 rounded-full font-medium">
                        Resolved
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
