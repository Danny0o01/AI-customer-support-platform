import React, { useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { Plus, Edit, Trash2, Search } from 'lucide-react'
import {
  getKbArticles,
  createKbArticle,
  updateKbArticle,
  deleteKbArticle,
} from '../lib/apiClient'

const MODAL_MODES = {
  NONE: 'none',
  CREATE: 'create',
  EDIT: 'edit',
  DELETE: 'delete',
}

export default function KbTable() {
  const [articles, setArticles] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [searchTerm, setSearchTerm] = useState('')
  const [modalMode, setModalMode] = useState(MODAL_MODES.NONE)
  const [editingArticle, setEditingArticle] = useState(null)
  const [formData, setFormData] = useState({
    title: '',
    content: '',
    tags: '',
    is_active: true,
  })

  const apiBase = import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000'
  const { companyKey } = useAuth()

  // Load articles
  useEffect(() => {
    if (!companyKey) {
      setLoading(false)
      setError('Missing companyKey - please login again')
      return
    }
    loadArticles()
  }, [companyKey])

  const loadArticles = async () => {
    setLoading(true)
    setError('')
    try {
      const response = await getKbArticles(companyKey)
      setArticles(response.data || [])
    } catch (err) {
      const status = err.response?.status
      const errorMsg = status === 403
        ? 'KB access denied (403): Invalid company key or tenant mismatch. Check Settings > Diagnostics.'
        : 'Failed to load knowledge base articles'
      setError(errorMsg)
      console.error('Load KB error:', err.message)
    } finally {
      setLoading(false)
    }
  }

  // Filter articles by search
  const filteredArticles = articles.filter(
    (a) =>
      a.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (a.tags || []).some((tag) =>
        tag.toLowerCase().includes(searchTerm.toLowerCase())
      )
  )

  // Modal handlers
  const openCreateModal = () => {
    setEditingArticle(null)
    setFormData({ title: '', content: '', tags: '', is_active: true })
    setModalMode(MODAL_MODES.CREATE)
  }

  const openEditModal = (article) => {
    setEditingArticle(article)
    setFormData({
      title: article.title,
      content: article.content,
      tags: (article.tags || []).join(', '),
      is_active: article.is_active,
    })
    setModalMode(MODAL_MODES.EDIT)
  }

  const closeModal = () => {
    setModalMode(MODAL_MODES.NONE)
    setEditingArticle(null)
    setFormData({ title: '', content: '', tags: '', is_active: true })
  }

  const handleSave = async () => {
    setError('')
    if (!formData.title.trim() || !formData.content.trim()) {
      setError('Title and content are required')
      return
    }

    if (!companyKey) {
      setError('Company key not configured. Please login again.')
      return
    }

    try {
      const payload = {
        title: formData.title,
        content: formData.content,
        tags: formData.tags
          .split(',')
          .map((t) => t.trim())
          .filter((t) => t),
        is_active: formData.is_active,
      }

      if (editingArticle) {
        // Update
        await updateKbArticle(editingArticle.id, companyKey, payload)
      } else {
        // Create
        await createKbArticle(companyKey, payload)
      }

      await loadArticles()
      closeModal()
    } catch (err) {
      const status = err.response?.status
      const message = err.response?.data?.message || err.response?.data?.error || err.message
      const errorMsg = status === 403 
        ? `Authorization failed (403): Tenant mismatch or invalid company key. Check Settings > Diagnostics.`
        : status === 400
        ? `Validation error: ${message}`
        : editingArticle
        ? 'Failed to update article'
        : 'Failed to create article'
      setError(errorMsg)
      console.error('Save error:', err.message)
    }
  }

  const handleDelete = async (article) => {
    if (!confirm(`Delete "${article.title}"?`)) return

    setError('')
    try {
      await deleteKbArticle(article.id, companyKey)
      await loadArticles()
    } catch (err) {
      setError('Failed to delete article')
      console.error('Delete error:', err.message)
    }
  }

  const toggleActive = async (article) => {
    setError('')
    try {
      await updateKbArticle(
        article.id,
        companyKey,
        { ...article, is_active: !article.is_active }
      )
      await loadArticles()
    } catch (err) {
      setError('Failed to update article')
      console.error('Toggle error:', err.message)
    }
  }

  return (
    <div className="p-8 max-w-7xl mx-auto">
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-gray-900 mb-2">Knowledge Base</h1>
        <p className="text-gray-600">
          Manage your help articles and improve AI responses
        </p>
      </div>

      {/* Toolbar */}
      <div className="flex gap-4 mb-6">
        <div className="flex-1 relative">
          <Search
            size={18}
            className="absolute left-3 top-3 text-gray-400"
          />
          <input
            type="text"
            placeholder="Search articles..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
          />
        </div>
        <button
          onClick={openCreateModal}
          className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg font-medium flex items-center gap-2 transition-colors"
        >
          <Plus size={18} />
          New Article
        </button>
      </div>

      {/* Error message */}
      {error && (
        <div className="mb-4 p-4 bg-red-100 text-red-700 rounded-lg">
          {error}
        </div>
      )}

      {/* Loading state */}
      {loading ? (
        <div className="text-center py-12">
          <div className="inline-block animate-spin">⏳</div>
          <p className="text-gray-600 mt-2">Loading articles...</p>
        </div>
      ) : filteredArticles.length === 0 ? (
        <div className="text-center py-12">
          <div className="text-4xl mb-2">📚</div>
          <p className="text-gray-600">
            {searchTerm
              ? 'No articles match your search'
              : 'No articles yet. Create your first one!'}
          </p>
        </div>
      ) : (
        <div className="bg-white rounded-lg shadow overflow-hidden">
          <table className="w-full">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-bold text-gray-600 uppercase tracking-wider">
                  Title
                </th>
                <th className="px-6 py-3 text-left text-xs font-bold text-gray-600 uppercase tracking-wider">
                  Tags
                </th>
                <th className="px-6 py-3 text-left text-xs font-bold text-gray-600 uppercase tracking-wider">
                  Status
                </th>
                <th className="px-6 py-3 text-left text-xs font-bold text-gray-600 uppercase tracking-wider">
                  Updated
                </th>
                <th className="px-6 py-3 text-right text-xs font-bold text-gray-600 uppercase tracking-wider">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {filteredArticles.map((article) => (
                <tr key={article.id} className="hover:bg-gray-50 transition-colors">
                  <td className="px-6 py-4">
                    <div className="font-semibold text-gray-900">
                      {article.title}
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex gap-1 flex-wrap">
                      {(article.tags || []).map((tag) => (
                        <span
                          key={tag}
                          className="inline-block px-2 py-1 bg-gray-100 text-gray-700 rounded-full text-xs"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <button
                      onClick={() => toggleActive(article)}
                      className={`px-3 py-1 rounded-full text-sm font-medium cursor-pointer transition-colors ${
                        article.is_active
                          ? 'bg-green-100 text-green-800 hover:bg-green-200'
                          : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                      }`}
                    >
                      {article.is_active ? 'Active' : 'Inactive'}
                    </button>
                  </td>
                  <td className="px-6 py-4 text-sm text-gray-600">
                    {new Date(article.updated_at).toLocaleDateString()}
                  </td>
                  <td className="px-6 py-4 text-right">
                    <div className="flex justify-end gap-2">
                      <button
                        onClick={() => openEditModal(article)}
                        className="p-2 text-blue-600 hover:bg-blue-50 rounded transition-colors"
                        title="Edit"
                      >
                        <Edit size={16} />
                      </button>
                      <button
                        onClick={() => handleDelete(article)}
                        className="p-2 text-red-600 hover:bg-red-50 rounded transition-colors"
                        title="Delete"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Modal */}
      {modalMode !== MODAL_MODES.NONE && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg shadow-lg max-w-2xl w-full mx-4 p-6">
            <h2 className="text-2xl font-bold mb-4 text-gray-900">
              {modalMode === MODAL_MODES.CREATE
                ? 'Create Article'
                : 'Edit Article'}
            </h2>

            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Title
                </label>
                <input
                  type="text"
                  value={formData.title}
                  onChange={(e) =>
                    setFormData({ ...formData, title: e.target.value })
                  }
                  className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
                  placeholder="Article title"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Content
                </label>
                <textarea
                  value={formData.content}
                  onChange={(e) =>
                    setFormData({ ...formData, content: e.target.value })
                  }
                  rows={6}
                  className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
                  placeholder="Article content"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Tags (comma-separated)
                </label>
                <input
                  type="text"
                  value={formData.tags}
                  onChange={(e) =>
                    setFormData({ ...formData, tags: e.target.value })
                  }
                  className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
                  placeholder="e.g., billing, account, troubleshooting"
                />
              </div>

              <div className="flex items-center">
                <input
                  type="checkbox"
                  id="isActive"
                  checked={formData.is_active}
                  onChange={(e) =>
                    setFormData({ ...formData, is_active: e.target.checked })
                  }
                  className="w-4 h-4 rounded focus:ring-2 focus:ring-blue-500"
                />
                <label htmlFor="isActive" className="ml-2 text-sm text-gray-700">
                  Active (AI can use this article)
                </label>
              </div>
            </div>

            <div className="mt-6 flex gap-3 justify-end">
              <button
                onClick={closeModal}
                className="px-4 py-2 border border-gray-300 rounded-lg font-medium text-gray-700 hover:bg-gray-50 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleSave}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium transition-colors"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
