import React, { useState, useEffect, useRef } from 'react'
import clsx from 'clsx'
import { Send, Loader } from 'lucide-react'
import { getMessages, sendMessage, getAgentSession, takeoverSession, updateSessionStatus } from '../lib/apiClient'
import { getSavedTheme } from '../lib/theme'

export default function ChatWindow({ session }) {
  const [messages, setMessages] = useState([])
  const [text, setText] = useState('')
  const [loading, setLoading] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [takenOver, setTakenOver] = useState(false)
  const [sessionDetails, setSessionDetails] = useState(null)
  const [wsConnected, setWsConnected] = useState(false)
  const [themeMode, setThemeMode] = useState(getSavedTheme().mode)
  const messagesEndRef = useRef(null)
  const wsRef = useRef(null)
  const currentAgent = localStorage.getItem('agentName')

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

  const isAssignedToCurrentAgent = (details) => {
    if (!details) return false
    const assignedName = details.assigned_agent_name
    if (!assignedName || !currentAgent) return false
    return assignedName.toLowerCase() === currentAgent.toLowerCase()
  }

  // Load take over state and session details
  useEffect(() => {
    if (!session) return

    const loadSessionDetails = async () => {
      try {
        const response = await getAgentSession(session.session_key)
        setSessionDetails(response.data)
        const companyId = localStorage.getItem('companyId')
        const takeoverKey = `takeover:${companyId}:${session.session_key}`
        const localTaken = localStorage.getItem(takeoverKey) === 'true'
        const assignedToCurrent = isAssignedToCurrentAgent(response.data)
        if (assignedToCurrent) {
          try { localStorage.setItem(takeoverKey, 'true') } catch (e) {}
        }
        setTakenOver(localTaken || assignedToCurrent)
      } catch (err) {
        console.error('Failed to load session details:', err.message)
      }
    }

    loadSessionDetails()
  }, [session])

  // Load messages when session changes
  useEffect(() => {
    if (!session) return

    const loadMessages = async () => {
      setLoading(true)
      setError('')
      setMessages([])
      try {
        const response = await getMessages(session.session_key)
        setMessages(response.data || [])
      } catch (err) {
        // Gracefully handle error - might be 404 for mock session
        console.error('Failed to load messages:', err.message)
        // For mock sessions, just show empty state
        setMessages([])
      } finally {
        setLoading(false)
      }
    }

    loadMessages()
  }, [session])

  // Auto-scroll to bottom
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  // WebSocket connection for realtime messages
  useEffect(() => {
    if (!session || session.isMock) return

    const companyKey = localStorage.getItem('companyKey')
    if (!companyKey) {
      console.warn('No companyKey found for WebSocket connection')
      return
    }

    // Connect to WebSocket
    const wsUrl = `ws://localhost:3000/ws`
    const ws = new WebSocket(wsUrl)
    wsRef.current = ws

    ws.addEventListener('open', () => {
      console.log('[Agent WS] Connected')
      setWsConnected(true)
      // Authenticate
      ws.send(JSON.stringify({
        type: 'auth',
        companyKey: companyKey,
        session_key: session.session_key,
        role: 'agent'
      }))
    })

    ws.addEventListener('message', (event) => {
      try {
        const data = JSON.parse(event.data)
        console.log('[Agent WS] Received:', data)

        if (data.type === 'authed') {
          console.log('[Agent WS] Authenticated')
        } else if (data.type === 'message_created' && data.message) {
          // New message from customer/agent via WebSocket
          const newMsg = data.message
          setMessages((prev) => {
            // Avoid duplicates
            if (prev.some(m => m.id === newMsg.id)) {
              return prev
            }
            return [...prev, newMsg]
          })
          window.dispatchEvent(new CustomEvent('agent-session-updated'))
        } else if ((data.type === 'session_status' || data.type === 'session_update') && data.session) {
          setSessionDetails((prev) => ({ ...(prev || {}), ...data.session }))
          if (data.session.assigned_agent_name && currentAgent && data.session.assigned_agent_name.toLowerCase() === currentAgent.toLowerCase()) {
            setTakenOver(true)
          }
          window.dispatchEvent(new CustomEvent('agent-session-updated'))
        } else if (data.type === 'session_resolved') {
          // Disable input immediately when resolved via WS event
          setSessionDetails((prev) => prev ? { ...prev, status: 'resolved' } : { status: 'resolved' })
          window.dispatchEvent(new CustomEvent('agent-session-updated'))
        }
      } catch (err) {
        console.error('[Agent WS] Parse error:', err)
      }
    })

    ws.addEventListener('error', (err) => {
      console.error('[Agent WS] Error:', err)
      setWsConnected(false)
    })

    ws.addEventListener('close', () => {
      console.log('[Agent WS] Disconnected')
      setWsConnected(false)
    })

    // Cleanup on unmount or session change
    return () => {
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close()
      }
      wsRef.current = null
    }
  }, [session])

  const handleTakeOver = async () => {
    if (!session) return

    const agentName = localStorage.getItem('agentName')
    if (!agentName) {
      setError('Agent name not found. Please login again.')
      return
    }

    const companyId = localStorage.getItem('companyId')
    if (!companyId) {
      setError('Company ID missing. Please login again.')
      return
    }
    
    try {
      // Call backend takeover endpoint
      await takeoverSession(session.session_key, agentName)
      
      // Update local state
      const takeoverKey = `takeover:${companyId}:${session.session_key}`
      localStorage.setItem(takeoverKey, 'true')
      setTakenOver(true)
      setError('')
    } catch (err) {
      setError('Failed to take over session. Please try again.')
      console.error('Takeover error:', err.message)
    }
  }

  const handleEndConversation = async () => {
    if (!session || session.isMock) return

    if (!confirm('Are you sure you want to end this conversation? This will mark it as resolved.')) {
      return
    }

    try {
      // FIX BUG 4: Call API to end conversation (sends closing message + updates status)
      const response = await fetch(
        `http://localhost:3000/api/sessions/${encodeURIComponent(session.session_key)}/end`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Company-Id': localStorage.getItem('companyId')
          }
        }
      )
      
      if (!response.ok) {
        throw new Error(`API error: ${response.status}`)
      }
      
      // Update session status in local state
      setSessionDetails(prev => prev ? { ...prev, status: 'resolved' } : null)
      setError('')
      alert('Conversation ended successfully. Customer can now rate the conversation.')
    } catch (err) {
      setError('Failed to end conversation. Please try again.')
      console.error('End conversation error:', err.message)
    }
  }

  const handleSend = async () => {
    if (!text.trim() || !session) return

    // Only allow sending for real sessions
    if (session.isMock) {
      setError('Create a real session to send messages')
      return
    }

    const messageContent = text
    setText('')
    setSending(true)
    setError('')

    try {
      const payload = {
        sender: 'agent',
        role: 'agent',
        content: messageContent,
      }
      const response = await sendMessage(session.session_key, payload)

      // Optimistic append using persisted payload (dedupe against WS by id)
      if (response.data && response.data.id) {
        setMessages((prev) => {
          if (prev.some((m) => m.id === response.data.id)) return prev
          return [...prev, response.data]
        })
      }
    } catch (err) {
      setError('Failed to send message. Please try again.')
      setText(messageContent)
      console.error('Send error:', err.message)
    } finally {
      setSending(false)
    }
  }

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  }

  if (!session) {
    return null
  }

  return (
    <div className={clsx('flex-1 flex flex-col', isDark ? 'bg-slate-950 text-slate-100' : 'bg-gray-50 text-gray-900')}>
      <div className={clsx('p-4 border-b', isDark ? 'bg-slate-900 border-slate-700' : 'bg-white border-gray-200')}>
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className={clsx('text-lg font-bold truncate', isDark ? 'text-white' : 'text-gray-900')}>{session.label}</div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className={clsx('inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold',
                session.status === 'open' ? (isDark ? 'bg-emerald-500/15 text-emerald-300' : 'bg-emerald-100 text-emerald-700') :
                session.status === 'escalated' ? (isDark ? 'bg-red-500/15 text-red-300' : 'bg-red-100 text-red-700') :
                (isDark ? 'bg-slate-700 text-slate-200' : 'bg-gray-100 text-gray-700')
              )}>
                {session.status === 'open' ? 'Open' : session.status === 'escalated' ? 'Escalated' : 'Resolved'}
              </span>
              {takenOver && (
                <span className={clsx('inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold', isDark ? 'bg-blue-500/15 text-blue-300' : 'bg-blue-100 text-blue-700')}>
                  Agent active
                </span>
              )}
              {sessionDetails?.assigned_agent_name && !takenOver && (
                <span className={clsx('inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold', isDark ? 'bg-violet-500/15 text-violet-300' : 'bg-violet-100 text-violet-700')}>
                  Assigned: {sessionDetails.assigned_agent_name}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={handleTakeOver}
              disabled={takenOver || session.isMock}
              className={clsx(
                'px-4 py-2 rounded-lg font-medium transition-colors',
                takenOver
                  ? 'bg-emerald-600 text-white cursor-not-allowed'
                  : 'bg-slate-700 hover:bg-slate-800 text-white'
              )}
            >
              {takenOver ? 'Taken over' : 'Take over'}
            </button>
            <button
              onClick={handleEndConversation}
              disabled={session.isMock || session.status === 'resolved'}
              className={clsx(
                'px-4 py-2 rounded-lg font-medium transition-colors',
                session.status === 'resolved'
                  ? 'bg-gray-400 text-white cursor-not-allowed'
                  : 'bg-red-600 hover:bg-red-700 text-white'
              )}
            >
              End conversation
            </button>
          </div>
        </div>
      </div>

      {/* Messages */}
      <div className={clsx('flex-1 overflow-auto p-4 space-y-4', isDark ? 'bg-slate-900' : 'bg-gray-50')}>
        {loading ? (
          <div className="flex items-center justify-center h-full">
            <div className="text-center">
              <Loader className="w-8 h-8 animate-spin text-blue-600 mx-auto mb-2" />
              <div className={isDark ? 'text-slate-300' : 'text-gray-600'}>Loading conversation...</div>
            </div>
          </div>
        ) : messages.length === 0 ? (
          <div className="flex items-center justify-center h-full">
            <div className={clsx('text-center', isDark ? 'text-slate-400' : 'text-gray-500')}>
              <div className="text-3xl mb-2">💬</div>
              <div>No messages yet</div>
              {session.isMock && (
                <div className="text-sm mt-2">
                  Create a real session to start messaging
                </div>
              )}
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id || msg.created_at}
              className={`flex ${msg.sender === 'agent' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={clsx('max-w-sm px-4 py-3 rounded-lg', isDark ? (
                  msg.sender === 'agent'
                    ? 'bg-blue-600 text-white rounded-br-none'
                    : msg.sender === 'ai'
                    ? 'bg-slate-700 text-slate-100 rounded-bl-none'
                    : 'bg-slate-800 border border-slate-600 text-slate-100 rounded-bl-none'
                ) : (
                  msg.sender === 'agent'
                    ? 'bg-blue-600 text-white rounded-br-none'
                    : msg.sender === 'ai'
                    ? 'bg-blue-100 text-gray-900 rounded-bl-none'
                    : 'bg-white border border-gray-200 text-gray-900 rounded-bl-none'
                ))}
              >
                {msg.sender === 'ai' && (
                  <div className={clsx('text-xs font-semibold mb-1', isDark ? 'text-blue-300' : 'text-blue-600')}>
                    🤖 AI Assistant
                    {msg.confidence && typeof msg.confidence === 'number' && !isNaN(msg.confidence) && msg.confidence >= 0 && msg.confidence <= 1
                      ? ` • ${Math.round(msg.confidence * 100)}%`
                      : msg.confidence && !isNaN(msg.confidence) ? ` • ${Math.round(msg.confidence)}%` : ''}
                  </div>
                )}
                <div className="text-sm">{msg.content}</div>
                {msg.kb_sources && msg.kb_sources.length > 0 && (
                  <div className="text-xs mt-2 opacity-75 border-t pt-2">
                    📚 Sources: {msg.kb_sources.map((s) => s.title).join(', ')}
                  </div>
                )}
              </div>
            </div>
          ))
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Input */}
      <div className={clsx('p-4 border-t', isDark ? 'bg-slate-900 border-slate-700' : 'bg-white border-gray-200')}>
        {error && (
          <div className={clsx('mb-3 p-3 rounded-lg text-sm', isDark ? 'bg-red-900 text-red-200' : 'bg-red-100 text-red-700')}>
            {error}
          </div>
        )}
        {sessionDetails?.status === 'resolved' ? (
          <div className={clsx('p-3 rounded-lg text-sm text-center', isDark ? 'bg-slate-800 text-slate-300' : 'bg-gray-100 text-gray-600')}>
            ✅ This conversation is resolved. No further messages can be sent.
          </div>
        ) : (
          <>
            {/* If assigned to another agent and not taken over locally, show banner */}
            {sessionDetails?.assigned_agent_name && !isAssignedToCurrentAgent(sessionDetails) && !takenOver && (
              <div className={clsx('mb-3 p-3 rounded-lg text-sm', isDark ? 'bg-yellow-900 text-yellow-200' : 'bg-yellow-50 text-yellow-800')}>
                Session assigned to {sessionDetails.assigned_agent_name}. Click "Take Over" to join.
              </div>
            )}
            <div className="flex gap-2">
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={handleKeyDown}
                disabled={sending || session.isMock || (!(takenOver || isAssignedToCurrentAgent(sessionDetails)))}
                rows={2}
                placeholder={
                  session.isMock
                    ? 'Create a real session to send messages'
                    : 'Write a reply... (Shift+Enter for new line)'
                }
                className={clsx('flex-1 border rounded-lg p-3 focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none resize-none', isDark ? 'bg-slate-800 border-slate-600 text-slate-100 disabled:bg-slate-700' : 'border-gray-300 bg-white text-gray-900 disabled:bg-gray-100')}
              />
              <button
                onClick={handleSend}
                disabled={sending || !text.trim() || session.isMock || (!(takenOver || isAssignedToCurrentAgent(sessionDetails)))}
                className="bg-blue-600 hover:bg-blue-700 disabled:bg-gray-400 text-white px-4 py-3 rounded-lg font-medium transition-colors flex items-center gap-2"
              >
                {sending ? (
                  <Loader size={18} className="animate-spin" />
                ) : (
                  <Send size={18} />
                )}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
