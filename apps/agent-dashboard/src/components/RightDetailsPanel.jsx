import React, { useState, useEffect } from 'react'
import clsx from 'clsx'
import { getSavedTheme } from '../lib/theme'

export default function RightDetailsPanel({ session }) {
  const [notes, setNotes] = useState('')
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

  // Load notes from localStorage when session changes
  useEffect(() => {
    if (!session) return
    const savedNotes = localStorage.getItem(`notes_${session.id}`)
    setNotes(savedNotes || '')
  }, [session])

  // Save notes to localStorage when they change
  const handleNotesChange = (value) => {
    setNotes(value)
    if (session) {
      localStorage.setItem(`notes_${session.id}`, value)
    }
  }

  if (!session) {
    return null
  }

  return (
    <aside className={clsx('w-80 p-4 border-l overflow-auto hidden lg:block', isDark ? 'bg-slate-900 text-slate-100 border-slate-700' : 'bg-white text-gray-900 border-gray-200')}>
      <h3 className={clsx('font-bold text-lg mb-6', isDark ? 'text-white' : 'text-gray-900')}>Session Details</h3>

      {/* Status */}
      <div className="mb-6">
        <label className={clsx('text-xs font-semibold uppercase tracking-wide', isDark ? 'text-slate-400' : 'text-gray-600')}>
          Status
        </label>
        <div className="mt-2">
          <span
            className={`inline-block px-3 py-1 rounded-full text-sm font-semibold ${
              session.status === 'open'
                ? isDark ? 'bg-green-900 text-green-200' : 'bg-green-100 text-green-800'
                : session.status === 'escalated'
                ? isDark ? 'bg-red-900 text-red-200' : 'bg-red-100 text-red-800'
                : isDark ? 'bg-slate-800 text-slate-300' : 'bg-gray-100 text-gray-800'
            }`}
          >
            {session.status.charAt(0).toUpperCase() + session.status.slice(1)}
          </span>
        </div>
      </div>

      {/* AI Confidence */}
      <div className="mb-6">
        <label className={clsx('text-xs font-semibold uppercase tracking-wide', isDark ? 'text-slate-400' : 'text-gray-600')}>
          AI Confidence
        </label>
        <div className="mt-2">
          <div className="flex items-center gap-2">
            <div className={clsx('flex-1 rounded-full h-2', isDark ? 'bg-slate-700' : 'bg-gray-200')}>
              <div
                className={`h-2 rounded-full transition-all ${
                  session.ai_confidence > 0.7
                    ? 'bg-green-500'
                    : session.ai_confidence > 0.4
                    ? 'bg-yellow-500'
                    : 'bg-red-500'
                }`}
                style={{ width: `${session.ai_confidence * 100}%` }}
              />
            </div>
            <span className={clsx('text-sm font-semibold', isDark ? 'text-slate-300' : 'text-gray-700')}>
              {(session.ai_confidence * 100).toFixed(0)}%
            </span>
          </div>
        </div>
      </div>

      {/* Escalation Reason */}
      {session.escalation_reason && (
        <div className="mb-6">
          <label className={clsx('text-xs font-semibold uppercase tracking-wide', isDark ? 'text-slate-400' : 'text-gray-600')}>
            Escalation Reason
          </label>
          <div className={clsx('mt-2 p-3 rounded-lg border', isDark ? 'bg-slate-800 border-slate-600' : 'bg-orange-50 border-orange-100')}>
            <p className={isDark ? 'text-slate-300' : 'text-gray-700'}>{session.escalation_reason}</p>
          </div>
        </div>
      )}

      {/* Queue state */}
      <div className="mb-6">
        <label className={clsx('text-xs font-semibold uppercase tracking-wide', isDark ? 'text-slate-400' : 'text-gray-600')}>
          Queue state
        </label>
        <div className={clsx('mt-2 p-3 rounded-lg border text-sm', isDark ? 'bg-slate-800 border-slate-600 text-slate-300' : 'bg-slate-50 border-slate-200 text-slate-700')}>
          {session.status === 'open' ? 'Waiting for agent attention.' :
           session.status === 'escalated' ? 'Escalated to a live agent.' :
           'This conversation is resolved and closed.'}
        </div>
      </div>

      {/* Notes */}
      <div className={clsx('border-t pt-4', isDark ? 'border-slate-700' : 'border-gray-200')}>
        <label className={clsx('text-xs font-semibold uppercase tracking-wide', isDark ? 'text-slate-400' : 'text-gray-600')}>
          Notes
        </label>
        <textarea
          value={notes}
          onChange={(e) => handleNotesChange(e.target.value)}
          placeholder="Add internal notes..."
          rows={6}
          className={clsx('w-full mt-2 p-3 border rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none resize-none', isDark ? 'bg-slate-800 border-slate-600 text-slate-100' : 'border-gray-300 bg-white text-gray-900')}
        />
        <p className={clsx('text-xs mt-2', isDark ? 'text-slate-400' : 'text-gray-500')}>Saved locally to browser</p>
      </div>
    </aside>
  )
}
