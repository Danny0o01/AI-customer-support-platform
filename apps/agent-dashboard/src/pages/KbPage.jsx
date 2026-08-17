import React, { useState, useEffect } from 'react'
import Sidebar from '../components/Sidebar'
import KbTable from '../components/KbTable'

export default function KbPage() {
  return (
    <div className="h-screen bg-gray-50 flex">
      <Sidebar currentFilter="kb" />
      <div className="flex-1 overflow-auto">
        <KbTable />
      </div>
    </div>
  )
}
