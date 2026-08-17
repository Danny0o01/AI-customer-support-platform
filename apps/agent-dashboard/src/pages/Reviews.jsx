import React, { useEffect, useMemo, useState } from 'react'
import Sidebar from '../components/Sidebar'
import { getAdminAgents, getAdminHierarchy, getAdminReviews, getAgentReviews } from '../lib/apiClient'
import { getSavedTheme } from '../lib/theme'

function getAvg(review) {
  // Overall satisfaction = average of 4 attributes
  const scores = [
    review.satisfaction_score,
    review.attribute_help_score,
    review.attribute_understood_score,
    review.attribute_next_step_score
  ].filter(s => Number.isFinite(Number(s)))
  if (scores.length === 0) return null
  return Number(((scores.reduce((a, b) => a + b, 0)) / scores.length).toFixed(1))
}

function toPercent(score) {
  if (score === null || score === undefined || Number.isNaN(Number(score))) return null
  return Number(score) * 10
}

function toScore(score, fallback = null) {
  const parsed = Number(score)
  if (Number.isFinite(parsed)) return parsed
  return fallback
}

function getSentiment(avg) {
  if (avg >= 8) return 'positive'
  if (avg >= 6) return 'neutral'
  return 'negative'
}

function detectTopic(text = '') {
  const lower = text.toLowerCase()
  if (/(phone|call|speak|human|agent)/.test(lower)) return 'Phone Customer Service'
  if (/(refund|bill|charge|payment|invoice)/.test(lower)) return 'Billing & Payments'
  if (/(bug|error|broken|issue|crash|problem)/.test(lower)) return 'Technical Help'
  if (/(login|password|account|access)/.test(lower)) return 'Account Access'
  return 'General Support'
}

function inRange(date, period, fromDate, toDate) {
  const ts = new Date(date).getTime()
  if (!Number.isFinite(ts)) return false
  const now = new Date()

  if (period === '7d') return ts >= now.getTime() - 7 * 24 * 60 * 60 * 1000
  if (period === '14d') return ts >= now.getTime() - 14 * 24 * 60 * 60 * 1000
  if (period === '30d') return ts >= now.getTime() - 30 * 24 * 60 * 60 * 1000
  if (period === 'month') {
    const start = new Date(now.getFullYear(), now.getMonth(), 1).getTime()
    return ts >= start
  }
  if (period === 'custom') {
    const from = fromDate ? new Date(fromDate).getTime() : null
    const to = toDate ? new Date(toDate + 'T23:59:59').getTime() : null
    if (from && ts < from) return false
    if (to && ts > to) return false
    return true
  }
  return true
}

function sentimentClasses(kind) {
  if (kind === 'positive') return 'text-emerald-700 bg-emerald-50 border-emerald-200'
  if (kind === 'negative') return 'text-red-700 bg-red-50 border-red-200'
  return 'text-amber-700 bg-amber-50 border-amber-200'
}

function getAllowedReviewScopes(agentPermissions = [], agentRole = '') {
  const normalizedRole = String(agentRole || '').toLowerCase()
  const hasCompanyAccess = agentPermissions.includes('can_view_analytics') || agentPermissions.includes('can_access_admin_workspace') || agentPermissions.includes('can_view_all_conversations') || normalizedRole.includes('admin') || normalizedRole.includes('manager') || normalizedRole.includes('ops')
  const hasOperationAccess = agentPermissions.includes('can_view_team_conversations') || hasCompanyAccess || normalizedRole.includes('team_leader') || normalizedRole.includes('leader')

  if (hasCompanyAccess) {
    return ['my', 'operation', 'team', 'company']
  }

  if (hasOperationAccess) {
    return ['my', 'team']
  }

  return ['my']
}

function getDefaultReviewScope(agentPermissions = [], agentRole = '') {
  const allowed = getAllowedReviewScopes(agentPermissions, agentRole)
  if (allowed.includes('company')) return 'company'
  if (allowed.includes('team')) return 'team'
  if (allowed.includes('operation')) return 'operation'
  if (allowed.includes('colleague')) return 'colleague'
  return 'my'
}

export default function Reviews() {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reviews, setReviews] = useState([])
  const [search, setSearch] = useState('')
  const [sentimentFilter, setSentimentFilter] = useState('all')
  const [topicFilter, setTopicFilter] = useState('all')
  const [period, setPeriod] = useState('30d')
  const [customFrom, setCustomFrom] = useState('')
  const [customTo, setCustomTo] = useState('')
  const [tooltip, setTooltip] = useState(null)
  const [selectedReview, setSelectedReview] = useState(null)
  const [themeMode, setThemeMode] = useState(getSavedTheme().mode)
  const [reviewScope, setReviewScope] = useState('my')
  const [selectedAgent, setSelectedAgent] = useState('')
  const [selectedTeam, setSelectedTeam] = useState('')
  const [selectedOperation, setSelectedOperation] = useState('')
  const [agentOptions, setAgentOptions] = useState([])
  const [hierarchyNodes, setHierarchyNodes] = useState([])
  const [operationLabel, setOperationLabel] = useState('Operation')

  const agentName = localStorage.getItem('agentName') || ''
  const agentRole = (localStorage.getItem('agentRole') || '').toLowerCase()
  const permissionsRaw = localStorage.getItem('agentPermissions')
  let agentPermissions = []
  try {
    agentPermissions = permissionsRaw ? JSON.parse(permissionsRaw) : []
  } catch {
    agentPermissions = []
  }
  const allowedReviewScopes = getAllowedReviewScopes(agentPermissions, agentRole)
  const canUseHierarchyScopes = allowedReviewScopes.length > 1 || (allowedReviewScopes[0] && allowedReviewScopes[0] !== 'my')

  useEffect(() => {
    if (!agentName) return
    const defaultScope = getDefaultReviewScope(agentPermissions, agentRole)
    if (defaultScope && defaultScope !== reviewScope && allowedReviewScopes.includes(defaultScope)) {
      setReviewScope(defaultScope)
    }
  }, [agentName, agentPermissions, agentRole, reviewScope, allowedReviewScopes])

  useEffect(() => {
    const load = async () => {
      setLoading(true)
      setError('')
      try {
        if (reviewScope === 'my' || !canUseHierarchyScopes) {
          const response = await getAgentReviews(agentName)
          setReviews(response.data.reviews || [])
          return
        }

        if (reviewScope === 'colleague') {
          const targetAgent = selectedAgent || agentName
          const response = await getAgentReviews(targetAgent)
          setReviews(response.data.reviews || [])
          return
        }

        const scopeMap = {
          operation: 'operation',
          team: 'team',
          company: 'company',
        }

        const response = await getAdminReviews({
          scope: scopeMap[reviewScope] || 'company',
          teamName: reviewScope === 'team' || reviewScope === 'operation' ? selectedTeam : '',
          operationName: reviewScope === 'operation' ? selectedOperation : '',
        })
        setReviews(response.data.reviews || [])
      } catch (err) {
        setError(err.response?.data?.error || err.message || 'Failed to load reviews')
      } finally {
        setLoading(false)
      }
    }

    if (agentName) {
      load()
    } else {
      setLoading(false)
      setError('Missing agent name. Please login again.')
    }
  }, [agentName, reviewScope, selectedAgent, selectedTeam, canUseHierarchyScopes])

  useEffect(() => {
    if (!canUseHierarchyScopes) return
    const loadAgents = async () => {
      try {
        const [agentsResponse, hierarchyResponse] = await Promise.all([
          getAdminAgents(),
          getAdminHierarchy(),
        ])

        const agents = agentsResponse.data?.agents || []
        const hierarchy = hierarchyResponse.data?.hierarchy || []
        const nextOperationLabel = hierarchyResponse.data?.operation_label || 'Operation'

        setAgentOptions(agents)
        setHierarchyNodes(hierarchy)
        setOperationLabel(nextOperationLabel)

        if (!selectedAgent && agents.length > 0) {
          setSelectedAgent(agents[0].name)
        }
        if (!selectedTeam && agents.length > 0) {
          setSelectedTeam(agents[0].team_name || '')
        }
        if (!selectedOperation && hierarchy.length > 0) {
          const rootOperation = hierarchy.find((node) => node.node_type === 'operation' && !node.parent_id)
          if (rootOperation) {
            setSelectedOperation(String(rootOperation.id))
          }
        }
      } catch {
        setAgentOptions([])
        setHierarchyNodes([])
      }
    }
    loadAgents()
  }, [canUseHierarchyScopes])

  const teamOptions = useMemo(() => {
    const uniq = new Set()
    if (hierarchyNodes.length > 0) {
      hierarchyNodes
        .filter((node) => node.node_type === 'team' || node.node_type === 'department' || node.node_type === 'pod' || node.node_type === 'branch' || node.node_type === 'campaign' || node.node_type === 'region')
        .forEach((node) => uniq.add(node.name))
    }

    agentOptions.forEach((a) => {
      if (a.team_name) uniq.add(a.team_name)
    })
    return Array.from(uniq)
  }, [agentOptions, hierarchyNodes])

  const filteredTeamAgents = useMemo(() => {
    if (!selectedTeam) return agentOptions
    return agentOptions.filter((agent) => (agent.team_name || '') === selectedTeam)
  }, [agentOptions, selectedTeam])

  useEffect(() => {
    if (!filteredTeamAgents.length) return
    const hasCurrentSelection = filteredTeamAgents.some((agent) => agent.name === selectedAgent)
    if (!hasCurrentSelection) {
      setSelectedAgent(filteredTeamAgents[0].name)
    }
  }, [filteredTeamAgents, selectedAgent])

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

  const enriched = useMemo(() => {
    return reviews
      .filter((review) => inRange(review.created_at, period, customFrom, customTo))
      .map((review) => {
        const satisfactionScore = toScore(review.satisfaction_score, null)
        const attrHelpScore = toScore(review.attribute_help_score, null)
        const attrUnderstoodScore = toScore(review.attribute_understood_score, null)
        const attrNextStepScore = toScore(review.attribute_next_step_score, null)
        const recommendScore = toScore(review.recommend_score, null)

        const safeReview = {
          ...review,
          satisfaction_score: satisfactionScore,
          attribute_help_score: attrHelpScore,
          attribute_understood_score: attrUnderstoodScore,
          attribute_next_step_score: attrNextStepScore,
          recommend_score: recommendScore,
        }

        const avg = getAvg(safeReview)
        const sentiment = getSentiment(avg)
        const topic = detectTopic(review.written_feedback || '')
        return { ...safeReview, avg, sentiment, topic }
      })
  }, [reviews, period, customFrom, customTo])

  const filtered = useMemo(() => {
    return enriched.filter((r) => {
      const matchesSearch = !search || `${r.written_feedback || ''} ${r.session_key}`.toLowerCase().includes(search.toLowerCase())
      const matchesSentiment = sentimentFilter === 'all' || r.sentiment === sentimentFilter
      const matchesTopic = topicFilter === 'all' || r.topic === topicFilter
      return matchesSearch && matchesSentiment && matchesTopic
    })
  }, [enriched, search, sentimentFilter, topicFilter])

  const metrics = useMemo(() => {
    const calcAvg = (key) => {
      if (filtered.length === 0) return null
      const values = filtered.map((r) => Number(r[key])).filter((n) => Number.isFinite(n))
      if (!values.length) return null
      return Number((values.reduce((a, b) => a + b, 0) / values.length).toFixed(2))
    }
    
    // Overall satisfaction = average of 4 attributes
    const overallSatisfaction = (() => {
      if (filtered.length === 0) return null
      const allScores = []
      filtered.forEach(r => {
        if (Number.isFinite(Number(r.satisfaction_score))) allScores.push(Number(r.satisfaction_score))
        if (Number.isFinite(Number(r.attribute_help_score))) allScores.push(Number(r.attribute_help_score))
        if (Number.isFinite(Number(r.attribute_understood_score))) allScores.push(Number(r.attribute_understood_score))
        if (Number.isFinite(Number(r.attribute_next_step_score))) allScores.push(Number(r.attribute_next_step_score))
      })
      if (allScores.length === 0) return null
      return Number((allScores.reduce((a, b) => a + b, 0) / allScores.length).toFixed(2))
    })()
    
    const recommendAvg = calcAvg('recommend_score')
    
    return {
      overall: overallSatisfaction,
      recommend: recommendAvg,
      satisfaction: calcAvg('satisfaction_score'),
      attribute_help: calcAvg('attribute_help_score'),
      attribute_understood: calcAvg('attribute_understood_score'),
      attribute_next_step: calcAvg('attribute_next_step_score'),
      total: filtered.length,
    }
  }, [filtered])

  const topicCounts = useMemo(() => {
    const map = {}
    filtered.forEach((r) => {
      map[r.topic] = (map[r.topic] || 0) + 1
    })
    return Object.entries(map)
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
  }, [filtered])

  const positiveComments = filtered.filter((r) => r.sentiment === 'positive')
  const criticalComments = filtered.filter((r) => r.sentiment !== 'positive')

  const bubbleData = useMemo(() => {
    const main = {
      key: 'Agent',
      label: 'Agent',
      sub: `${filtered.length} reviews`,
      size: 340,
      x: 55,
      y: 100,
      count: filtered.length,
      labelClass: 'text-2xl md:text-[30px] font-semibold',
      subClass: 'text-sm md:text-base',
    }
    const next = topicCounts.slice(0, 3).map((topic, idx) => ({
      key: topic.name,
      label: topic.name,
      sub: `${topic.count} mentions`,
      size: idx === 0 ? 220 : 185,
      x: idx === 0 ? 440 : idx === 1 ? 700 : 560,
      y: idx === 0 ? 55 : idx === 1 ? 235 : 325,
      count: topic.count,
      labelClass: idx === 0 ? 'text-lg md:text-[22px] font-semibold' : 'text-base md:text-xl font-semibold',
      subClass: idx === 0 ? 'text-xs md:text-sm' : 'text-xs',
    }))
    return [main, ...next]
  }, [filtered.length, topicCounts])

  const handleBubbleHover = (event, bubble) => {
    const tooltipWidth = 320
    const tooltipHeight = 230
    const pad = 12
    const maxX = window.innerWidth - tooltipWidth - pad
    const maxY = window.innerHeight - tooltipHeight - pad
    const nextX = Math.min(maxX, Math.max(pad, event.clientX + 14))
    const nextY = Math.min(maxY, Math.max(pad, event.clientY + 14))
    setTooltip({ bubble, x: nextX, y: nextY })
  }

  return (
    <div className={`h-screen flex ${isDark ? 'bg-slate-950 text-slate-100' : 'bg-gray-50 text-gray-900'}`}>
      <Sidebar currentFilter="reviews" />
      <div className="flex-1 overflow-auto">
        <div className="max-w-7xl mx-auto px-6 md:px-10 py-8 md:py-10 space-y-8">
          {loading ? (
            <ShellCard dark={isDark}>Loading reviews…</ShellCard>
          ) : error ? (
            <ShellCard dark={isDark} className="border-red-300 bg-red-50 text-red-700">{error}</ShellCard>
          ) : (
            <>
              <ShellCard dark={isDark} className="p-8 md:p-10">
                <div className="flex flex-col xl:flex-row xl:items-start xl:justify-between gap-8">
                  <div className="max-w-3xl">
                    <h1 className={`text-3xl md:text-4xl font-semibold tracking-tight ${isDark ? 'text-white' : 'text-gray-900'}`}>Performance Analytics</h1>
                    <p className={`mt-3 text-sm md:text-base ${isDark ? 'text-slate-300' : 'text-gray-500'}`}>
                      Operational review intelligence for <span className={`font-medium ${isDark ? 'text-slate-100' : 'text-gray-700'}`}>{agentName || 'agent team'}</span>.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 min-w-[340px]">
                    <CircularKpi title="Overall Satisfaction" value={metrics.overall} dark={isDark} tone="primary" />
                    <CircularKpi title="Customer Recommend" value={metrics.recommend} dark={isDark} tone="secondary" />
                  </div>
                </div>

                <div className="mt-6">
                  {canUseHierarchyScopes ? (
                    <div className={`mb-4 rounded-xl border px-4 py-3 ${isDark ? 'border-slate-700 bg-slate-900' : 'border-gray-200 bg-gray-50'}`}>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        <div>
                          <label className={`block text-xs mb-1 ${isDark ? 'text-slate-400' : 'text-gray-600'}`}>Review Scope</label>
                          <select
                            value={reviewScope}
                            onChange={(e) => setReviewScope(e.target.value)}
                            className={`w-full border rounded-lg px-3 py-2 text-sm ${isDark ? 'bg-slate-800 border-slate-600 text-slate-100' : 'bg-white border-gray-300 text-gray-900'}`}
                          >
                            {allowedReviewScopes.includes('my') && <option value="my">My Review</option>}
                            {allowedReviewScopes.includes('operation') && <option value="operation">{operationLabel}</option>}
                            {allowedReviewScopes.includes('colleague') && <option value="colleague">Colleague / Agent</option>}
                            {allowedReviewScopes.includes('team') && <option value="team">Team</option>}
                            {allowedReviewScopes.includes('company') && <option value="company">Company Aggregate</option>}
                          </select>
                        </div>

                        {reviewScope === 'colleague' ? (
                          <div>
                            <label className={`block text-xs mb-1 ${isDark ? 'text-slate-400' : 'text-gray-600'}`}>Search or select agent...</label>
                            <select
                              value={selectedAgent}
                              onChange={(e) => setSelectedAgent(e.target.value)}
                              className={`w-full border rounded-lg px-3 py-2 text-sm ${isDark ? 'bg-slate-800 border-slate-600 text-slate-100' : 'bg-white border-gray-300 text-gray-900'}`}
                            >
                              {agentOptions.map((a) => (
                                <option key={a.id} value={a.name}>{a.name}</option>
                              ))}
                            </select>
                          </div>
                        ) : null}

                        {(reviewScope === 'team' || reviewScope === 'operation') ? (
                          <>
                            {reviewScope === 'operation' ? (
                              <div>
                                <label className={`block text-xs mb-1 ${isDark ? 'text-slate-400' : 'text-gray-600'}`}>Select {operationLabel}</label>
                                <select
                                  value={selectedOperation}
                                  onChange={(e) => setSelectedOperation(e.target.value)}
                                  className={`w-full border rounded-lg px-3 py-2 text-sm ${isDark ? 'bg-slate-800 border-slate-600 text-slate-100' : 'bg-white border-gray-300 text-gray-900'}`}
                                >
                                  <option value="">All {operationLabel === 'Operation' ? 'Operations' : operationLabel + 's'}</option>
                                  {hierarchyNodes
                                    .filter((node) => node.node_type === 'operation' || node.node_type === 'department' || node.node_type === 'region' || node.node_type === 'branch')
                                    .map((node) => (
                                      <option key={node.id} value={node.name}>{node.name}</option>
                                    ))}
                                </select>
                              </div>
                            ) : (
                              <div>
                                <label className={`block text-xs mb-1 ${isDark ? 'text-slate-400' : 'text-gray-600'}`}>Select Team</label>
                                <select
                                  value={selectedTeam}
                                  onChange={(e) => setSelectedTeam(e.target.value)}
                                  className={`w-full border rounded-lg px-3 py-2 text-sm ${isDark ? 'bg-slate-800 border-slate-600 text-slate-100' : 'bg-white border-gray-300 text-gray-900'}`}
                                >
                                  <option value="">All Teams</option>
                                  {teamOptions.map((teamName) => (
                                    <option key={teamName} value={teamName}>{teamName}</option>
                                  ))}
                                </select>
                              </div>
                            )}

                            {selectedTeam || selectedOperation ? (
                              <div>
                                <label className={`block text-xs mb-1 ${isDark ? 'text-slate-400' : 'text-gray-600'}`}>Search or select agent...</label>
                                <select
                                  value={selectedAgent}
                                  onChange={(e) => setSelectedAgent(e.target.value)}
                                  className={`w-full border rounded-lg px-3 py-2 text-sm ${isDark ? 'bg-slate-800 border-slate-600 text-slate-100' : 'bg-white border-gray-300 text-gray-900'}`}
                                >
                                  {filteredTeamAgents.map((agent) => (
                                    <option key={agent.id} value={agent.name}>{agent.name}</option>
                                  ))}
                                </select>
                              </div>
                            ) : null}
                          </>
                        ) : null}
                      </div>
                    </div>
                  ) : null}

                  <FilterBar
                    dark={isDark}
                    period={period}
                    setPeriod={setPeriod}
                    customFrom={customFrom}
                    setCustomFrom={setCustomFrom}
                    customTo={customTo}
                    setCustomTo={setCustomTo}
                  />
                </div>
              </ShellCard>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <KpiCard label="Overall Satisfaction" value={metrics.overall} dark={isDark} color="var(--app-primary)" />
                <KpiCard label="Customer Recommend" value={metrics.recommend} dark={isDark} color="var(--app-secondary)" />
                <KpiCard label="Did Their Best to Help" value={metrics.attribute_help} dark={isDark} color="var(--app-primary)" />
                <KpiCard label="Agent Understood Needs" value={metrics.attribute_understood} dark={isDark} color="var(--app-secondary)" />
              </div>

              <ShellCard dark={isDark} className="p-6 md:p-8">
                <div className="mb-5">
                  <h2 className={`text-lg font-semibold ${isDark ? 'text-white' : 'text-gray-900'}`}>Topic Volume Map</h2>
                  <p className={`text-sm mt-1 ${isDark ? 'text-slate-300' : 'text-gray-500'}`}>Large-circle volume view with contextual intelligence tooltip.</p>
                </div>
                <div className={`relative rounded-xl h-[620px] overflow-x-auto overflow-y-hidden ${isDark ? 'border border-slate-700 bg-slate-900' : 'border border-gray-100 bg-white'}`}>
                  <div className="relative min-w-[980px] min-h-[620px]">
                    {bubbleData.map((bubble) => (
                      <button
                        key={bubble.key}
                        type="button"
                        onMouseEnter={(e) => handleBubbleHover(e, bubble)}
                        onMouseMove={(e) => handleBubbleHover(e, bubble)}
                        onMouseLeave={() => setTooltip(null)}
                        className="absolute rounded-full text-center transition-all duration-150 hover:scale-[1.02]"
                        style={{
                          left: bubble.x,
                          top: bubble.y,
                          width: bubble.size,
                          height: bubble.size,
                          border: `4px solid var(--app-secondary)`,
                          background: isDark ? '#0f172a' : '#ffffff',
                        }}
                      >
                        <div className="h-full w-full flex flex-col items-center justify-center px-6">
                          <div className={`${bubble.labelClass} leading-tight ${isDark ? 'text-slate-100' : 'text-gray-800'}`}>{bubble.label}</div>
                          <div className={`${bubble.subClass} mt-2 ${isDark ? 'text-slate-300' : 'text-gray-500'}`}>{bubble.sub}</div>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              </ShellCard>

              <ShellCard dark={isDark} className="p-6 md:p-8">
                <div className="flex flex-col lg:flex-row gap-4 lg:items-center lg:justify-between">
                  <div>
                    <h2 className={`text-lg font-semibold ${isDark ? 'text-white' : 'text-gray-900'}`}>Feedback Explorer</h2>
                    <p className={`text-sm mt-1 ${isDark ? 'text-slate-300' : 'text-gray-500'}`}>Search and segment comments by sentiment/topic.</p>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2 w-full lg:w-auto">
                    <input
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search session or comment..."
                      className={`rounded-lg px-3 py-2 text-sm w-full sm:w-72 focus:outline-none focus:ring-2 ${isDark ? 'border border-slate-600 bg-slate-900 text-slate-100 focus:ring-slate-700' : 'border border-gray-200 bg-white focus:ring-blue-100'}`}
                    />
                    <select
                      value={sentimentFilter}
                      onChange={(e) => setSentimentFilter(e.target.value)}
                      className={`rounded-lg px-3 py-2 text-sm ${isDark ? 'border border-slate-600 bg-slate-900 text-slate-100' : 'border border-gray-200 bg-white'}`}
                    >
                      <option value="all">All sentiments</option>
                      <option value="positive">Positive</option>
                      <option value="neutral">Neutral</option>
                      <option value="negative">Negative</option>
                    </select>
                    <select
                      value={topicFilter}
                      onChange={(e) => setTopicFilter(e.target.value)}
                      className={`rounded-lg px-3 py-2 text-sm ${isDark ? 'border border-slate-600 bg-slate-900 text-slate-100' : 'border border-gray-200 bg-white'}`}
                    >
                      <option value="all">All topics</option>
                      {topicCounts.map((t) => (
                        <option key={t.name} value={t.name}>{t.name}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap gap-2">
                  <Pill label={`Positive ${positiveComments.length}`} tone="positive" />
                  <Pill label={`Neutral/Negative ${criticalComments.length}`} tone="negative" />
                  <Pill label={`Filtered ${metrics.total}`} tone="neutral" />
                </div>

                <div className="mt-6 grid grid-cols-1 xl:grid-cols-2 gap-5">
                  <CommentPanel
                    title="Critics / Neutral"
                    subtitle="Lower and mixed satisfaction feedback"
                    items={criticalComments}
                    emptyText="No neutral or critical comments in this filter set."
                    onOpen={setSelectedReview}
                    dark={isDark}
                  />
                  <CommentPanel
                    title="Fans / Positive"
                    subtitle="High-satisfaction customer feedback"
                    items={positiveComments}
                    emptyText="No positive comments in this filter set."
                    onOpen={setSelectedReview}
                    dark={isDark}
                  />
                </div>
              </ShellCard>
            </>
          )}
        </div>
      </div>

      {tooltip && (
        <div
          className="fixed z-50 w-[300px] rounded-xl bg-gray-900 text-white p-4 shadow-2xl pointer-events-none"
          style={{ left: tooltip.x, top: tooltip.y }}
        >
          <div className="text-sm font-semibold">{tooltip.bubble.label}</div>
          <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
            <MetricChip label="Volume" value={String(tooltip.bubble.count)} tone="neutral" />
            <MetricChip label="Impact" value={metrics.overall !== null ? `${toPercent(metrics.overall).toFixed(1)}%` : '—'} tone="good" />
            <MetricChip label="Recommend" value={metrics.recommend !== null ? `${toPercent(metrics.recommend).toFixed(1)}%` : '—'} tone="good" />
            <MetricChip label="Negative" value={`${Math.round((criticalComments.length / Math.max(filtered.length, 1)) * 100)}%`} tone="bad" />
          </div>
          <div className="mt-3 border-t border-gray-700 pt-3">
            <div className="text-[11px] uppercase tracking-wide text-gray-400">Top subtopics</div>
            <div className="mt-2 space-y-1 text-xs text-gray-200">
              {topicCounts.slice(0, 3).map((t) => (
                <div key={t.name} className="flex justify-between"><span>{t.name}</span><span>{t.count}</span></div>
              ))}
            </div>
          </div>
        </div>
      )}

      {selectedReview && (
        <ReviewDetailModal review={selectedReview} onClose={() => setSelectedReview(null)} dark={isDark} />
      )}
    </div>
  )
}

function ShellCard({ children, className = '', dark = false }) {
  return <div className={`${dark ? 'bg-slate-900 border-slate-700' : 'bg-white border-gray-200'} border rounded-xl shadow-sm ${className}`}>{children}</div>
}

function CircularKpi({ title, value, dark, tone = 'primary' }) {
  const pct = value === null || value === undefined ? null : Math.max(0, Math.min(100, toPercent(value)))
  const strokeColor = tone === 'primary' ? 'var(--app-primary)' : 'var(--app-secondary)'
  const gaugeBg = dark ? '#334155' : '#e2e8f0'
  const ringStyle = pct === null
    ? { background: `conic-gradient(${gaugeBg} 0deg 360deg)` }
    : { background: `conic-gradient(${strokeColor} ${Math.round((pct / 100) * 360)}deg, ${gaugeBg} 0deg)` }

  return (
    <div className={`${dark ? 'bg-slate-900 border-slate-700' : 'bg-white border-gray-200'} border rounded-xl px-4 py-4 shadow-sm flex items-center gap-4`}>
      <div className="relative h-24 w-24 rounded-full p-[8px]" style={ringStyle}>
        <div className={`h-full w-full rounded-full flex items-center justify-center ${dark ? 'bg-slate-900 text-white' : 'bg-white text-gray-900'}`}>
          <div className="text-center">
            <div className="text-lg font-semibold leading-none">{pct === null ? '—' : `${pct.toFixed(1)}%`}</div>
          </div>
        </div>
      </div>
      <div>
        <div className={`text-xs uppercase tracking-wide ${dark ? 'text-slate-400' : 'text-gray-400'}`}>{title}</div>
        <div className={`text-sm mt-1 ${dark ? 'text-slate-300' : 'text-gray-600'}`}>{pct === null ? 'No data yet' : 'Percent of max score'}</div>
      </div>
    </div>
  )
}

function FilterBar({ dark, period, setPeriod, customFrom, setCustomFrom, customTo, setCustomTo }) {
  return (
    <div className={`${dark ? 'border-slate-700 bg-slate-900' : 'border-gray-200 bg-gray-50'} border rounded-xl p-4`}>
      <div className={`text-xs uppercase tracking-wide mb-2 ${dark ? 'text-slate-400' : 'text-gray-400'}`}>Time Period</div>
      <div className="flex flex-wrap gap-2 items-center">
        <select value={period} onChange={(e) => setPeriod(e.target.value)} className={`${dark ? 'border-slate-600 bg-slate-900 text-slate-100' : 'border-gray-300 bg-white'} border rounded-lg px-3 py-2 text-sm`}>
          <option value="7d">Last 7 days</option>
          <option value="14d">Last 14 days</option>
          <option value="30d">Last 30 days</option>
          <option value="month">This month</option>
          <option value="custom">Custom range</option>
        </select>
        {period === 'custom' && (
          <>
            <input type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} className={`${dark ? 'border-slate-600 bg-slate-900 text-slate-100' : 'border-gray-300 bg-white'} border rounded-lg px-3 py-2 text-sm`} />
            <input type="date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} className={`${dark ? 'border-slate-600 bg-slate-900 text-slate-100' : 'border-gray-300 bg-white'} border rounded-lg px-3 py-2 text-sm`} />
          </>
        )}
      </div>
    </div>
  )
}

function KpiCard({ label, value, dark, color }) {
  const num = value === null || value === undefined ? null : Number(value)
  const pct = num === null ? 0 : Math.max(0, Math.min(100, num * 10))
  return (
    <div className={`${dark ? 'bg-slate-900 border-slate-700' : 'bg-white border-gray-200'} border rounded-xl shadow-sm px-5 py-4 min-h-[128px] flex flex-col justify-between`}>
      <div className={`text-xs uppercase tracking-wide ${dark ? 'text-slate-400' : 'text-gray-400'}`}>{label}</div>
      <div className={`text-3xl font-semibold ${dark ? 'text-white' : 'text-gray-900'}`}>
        {num === null ? '—' : `${toPercent(num).toFixed(1)}%`}
      </div>
      <div className={`${dark ? 'bg-slate-800' : 'bg-gray-100'} h-1.5 rounded-full overflow-hidden`}>
        <div className="h-full" style={{ width: `${pct}%`, background: color }} />
      </div>
    </div>
  )
}

function MetricChip({ label, value, tone }) {
  const toneClass = tone === 'good' ? 'text-emerald-300' : tone === 'bad' ? 'text-red-300' : 'text-gray-200'
  return (
    <div className="bg-gray-800 rounded-md px-2 py-1 border border-gray-700">
      <div className="text-[10px] text-gray-400 uppercase">{label}</div>
      <div className={`text-sm font-semibold ${toneClass}`}>{value}</div>
    </div>
  )
}

function Pill({ label, tone = 'neutral' }) {
  const cls = tone === 'positive'
    ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
    : tone === 'negative'
      ? 'bg-red-50 border-red-200 text-red-700'
      : 'bg-gray-50 border-gray-200 text-gray-700'
  return <span className={`text-xs px-3 py-1 rounded-full border ${cls}`}>{label}</span>
}

function CommentPanel({ title, subtitle, items, emptyText, onOpen, dark }) {
  return (
    <div className={`${dark ? 'border-slate-700 bg-slate-900' : 'border-gray-200 bg-white'} border rounded-xl overflow-hidden`}>
      <div className={`px-4 py-3 border-b ${dark ? 'border-slate-700 bg-slate-900' : 'border-gray-100 bg-gray-50'}`}>
        <div className={`font-semibold text-sm ${dark ? 'text-white' : 'text-gray-900'}`}>{title}</div>
        <div className={`text-xs mt-0.5 ${dark ? 'text-slate-300' : 'text-gray-500'}`}>{subtitle}</div>
      </div>
      <div className={`max-h-[420px] overflow-auto divide-y ${dark ? 'divide-slate-700' : 'divide-gray-100'}`}>
        {items.length === 0 ? (
          <div className={`p-6 text-sm ${dark ? 'text-slate-400' : 'text-gray-400'}`}>{emptyText}</div>
        ) : (
          items.map((review) => (
            <div key={review.id} className={`p-4 transition-colors ${dark ? 'hover:bg-slate-800' : 'hover:bg-gray-50'}`}>
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className={`text-[11px] px-2 py-1 rounded-full border ${sentimentClasses(review.sentiment)}`}>{toPercent(review.avg).toFixed(1)}%</span>
                  <span className={`text-xs ${dark ? 'text-slate-300' : 'text-gray-500'}`}>{review.topic}</span>
                </div>
                <span className={`text-[11px] ${dark ? 'text-slate-400' : 'text-gray-400'}`}>{new Date(review.created_at).toLocaleDateString()}</span>
              </div>
              <p className={`mt-2 text-sm leading-6 whitespace-pre-wrap max-h-24 overflow-hidden ${dark ? 'text-slate-200' : 'text-gray-700'}`}>
                {review.written_feedback || 'No written feedback provided.'}
              </p>
              <button type="button" onClick={() => onOpen(review)} className="mt-3 text-xs text-blue-600 hover:text-blue-700 font-medium">Go to Response →</button>
            </div>
          ))
        )}
      </div>
    </div>
  )
}

function ReviewDetailModal({ review, onClose, dark }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] flex items-center justify-center p-4" onClick={onClose}>
      <div className={`${dark ? 'bg-slate-900 border-slate-700' : 'bg-white border-gray-200'} border rounded-xl shadow-xl w-full max-w-3xl max-h-[90vh] overflow-auto`} onClick={(e) => e.stopPropagation()}>
        <div className={`px-6 py-5 border-b ${dark ? 'border-slate-700' : 'border-gray-200'} flex items-start justify-between gap-4`}>
          <div>
            <div className={`text-xs uppercase tracking-wide ${dark ? 'text-slate-400' : 'text-gray-400'}`}>Detailed Feedback</div>
            <div className="mt-2 flex items-center gap-3">
              <span className="text-4xl leading-none">{getAvg(review) >= 8 ? '😊' : getAvg(review) >= 6 ? '😐' : '☹️'}</span>
              <div className={`text-4xl font-semibold ${dark ? 'text-white' : 'text-gray-900'}`}>{toPercent(getAvg(review)).toFixed(1)}<span className={`text-base font-normal ${dark ? 'text-slate-400' : 'text-gray-400'}`}>%</span></div>
            </div>
          </div>
          <div className="text-right">
            <div className={`text-xs ${dark ? 'text-slate-400' : 'text-gray-400'}`}>Date</div>
            <div className={`text-sm mt-1 ${dark ? 'text-slate-200' : 'text-gray-600'}`}>{new Date(review.created_at).toLocaleString()}</div>
            <div className={`text-xs mt-3 ${dark ? 'text-slate-400' : 'text-gray-400'}`}>Session</div>
            <div className={`font-mono text-xs ${dark ? 'text-slate-200' : 'text-gray-600'}`}>{review.session_key}</div>
          </div>
        </div>

        <div className="px-6 py-5 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <MetricBar label="1. Were you satisfied with the support you received?" value={review.satisfaction_score} dark={dark} />
            <MetricBar label="2. Did this agent do their best to help?" value={review.attribute_help_score} dark={dark} />
            <MetricBar label="3. Did the agent understand what you needed?" value={review.attribute_understood_score} dark={dark} />
            <MetricBar label="4. Was the next step clear and helpful?" value={review.attribute_next_step_score} dark={dark} />
            <MetricBar label="5. Would you recommend this support experience to someone else?" value={review.recommend_score} dark={dark} />
          </div>
          <div className={`border-t ${dark ? 'border-slate-700' : 'border-gray-100'} pt-5`}>
            <div className={`text-xs uppercase tracking-wide mb-2 ${dark ? 'text-slate-400' : 'text-gray-400'}`}>Written Comment</div>
            <div className={`rounded-lg border p-4 text-sm leading-6 whitespace-pre-wrap ${dark ? 'border-slate-700 bg-slate-800 text-slate-100' : 'border-gray-200 bg-gray-50 text-gray-700'}`}>
              {review.written_feedback || 'No written feedback provided.'}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

function MetricBar({ label, value, dark }) {
  const isMissing = value === null || value === undefined || value === ''
  const num = isMissing ? null : Number(value)
  const pct = num === null || Number.isNaN(num) ? 0 : Math.max(0, Math.min(100, num * 10))
  const color = num >= 8 ? '#10b981' : num >= 6 ? '#f59e0b' : '#ef4444'
  return (
    <div>
      <div className="flex justify-between items-center mb-1">
        <span className={`text-sm ${dark ? 'text-slate-300' : 'text-gray-600'}`}>{label}</span>
        <span className={`text-sm font-semibold ${dark ? 'text-white' : 'text-gray-900'}`}>{num === null || Number.isNaN(num) ? '—' : `${toPercent(num).toFixed(1)}%`}</span>
      </div>
      <div className={`${dark ? 'bg-slate-800' : 'bg-gray-100'} h-2 rounded-full overflow-hidden`}>
        <div className="h-full" style={{ width: `${pct}%`, background: num === null || Number.isNaN(num) ? '#94a3b8' : color }} />
      </div>
    </div>
  )
}
