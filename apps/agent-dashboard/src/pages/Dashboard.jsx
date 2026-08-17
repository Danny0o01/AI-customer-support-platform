import React, { useState, useEffect } from 'react'
import clsx from 'clsx'
import Sidebar from '../components/Sidebar'
import ConversationList from '../components/ConversationList'
import ChatWindow from '../components/ChatWindow'
import RightDetailsPanel from '../components/RightDetailsPanel'
import { getSavedTheme } from '../lib/theme'

export default function Dashboard({ filter = 'open' }) {
  const [selectedSession, setSelectedSession] = useState(null)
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

  return (
    <div className={clsx('h-screen text-gray-900 flex', isDark ? 'bg-slate-950' : 'bg-gray-50')}>
      <Sidebar currentFilter={filter} />
      <ConversationList
        filter={filter}
        onSelectSession={setSelectedSession}
        selectedSession={selectedSession}
      />
      {selectedSession ? (
        <>
          <ChatWindow session={selectedSession} />
          <RightDetailsPanel session={selectedSession} />
        </>
      ) : (
        <div className={clsx('flex-1 flex items-center justify-center', isDark ? 'bg-slate-950' : 'bg-gray-50')}>
          <div className="text-center">
            <div className="text-6xl mb-4">📬</div>
            <div className={clsx('text-xl font-semibold', isDark ? 'text-white' : 'text-gray-900')}>No session selected</div>
            <div className={isDark ? 'text-slate-400' : 'text-gray-600'}>Choose a conversation from the list to get started</div>
          </div>
        </div>
      )}
    </div>
  )
}
