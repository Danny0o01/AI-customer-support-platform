import React from 'react'
import { Link } from 'react-router-dom'
import Sidebar from '../components/Sidebar'

export default function AdminWorkspace() {
  const role = localStorage.getItem('agentRoleName') || localStorage.getItem('agentRole') || 'Role'

  const cards = [
    { title: 'Team Management', path: '/admin/team', desc: 'Add/edit/deactivate users and assign teams.' },
    { title: 'Permissions / Roles', path: '/admin/roles', desc: 'Manage role assignments and hierarchy.' },
    { title: 'Company Settings', path: '/admin/company-settings', desc: 'Configure company operational settings.' },
    { title: 'Audit Logs', path: '/admin/audit', desc: 'Review admin changes and activity history.' },
  ]

  return (
    <div className="h-screen bg-gray-50 flex">
      <Sidebar currentFilter="admin" />
      <div className="flex-1 p-8 overflow-auto">
        <div className="max-w-6xl mx-auto">
          <h1 className="text-3xl font-bold text-gray-900">Admin Workspace</h1>
          <p className="text-gray-600 mt-2">Role-aware company operations workspace for privileged users.</p>
          <div className="mt-3 inline-flex px-3 py-1 rounded-full bg-blue-50 text-blue-700 text-xs font-semibold">{role}</div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mt-8">
            {cards.map((card) => (
              <Link key={card.path} to={card.path} className="bg-white border border-gray-200 rounded-xl p-5 shadow-sm hover:shadow-md transition-shadow">
                <div className="text-lg font-semibold text-gray-900">{card.title}</div>
                <div className="text-sm text-gray-600 mt-2">{card.desc}</div>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
