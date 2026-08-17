// apps/agent-dashboard/src/components/KbManagement.jsx
// Phase 3: KB Article Management UI

import { useState, useEffect } from 'react';
import { apiClient } from '../lib/apiClient';
import './KbManagement.css';

export function KbManagement({ companyKey }) {
  const [articles, setArticles] = useState([]);
  const [filteredArticles, setFilteredArticles] = useState([]);
  const [loading, setLoading] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [formData, setFormData] = useState({
    title: '',
    content: '',
    intents: [],
    keywords: [],
    category: ''
  });

  // Load articles on mount
  useEffect(() => {
    loadArticles();
  }, []);

  // Filter articles when search or category changes
  useEffect(() => {
    let filtered = articles;
    if (searchTerm) {
      filtered = filtered.filter(a => 
        a.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
        a.content.toLowerCase().includes(searchTerm.toLowerCase())
      );
    }
    if (categoryFilter) {
      filtered = filtered.filter(a => a.category === categoryFilter);
    }
    setFilteredArticles(filtered);
  }, [articles, searchTerm, categoryFilter]);

  async function loadArticles() {
    setLoading(true);
    try {
      const data = await fetch(`http://localhost:3000/api/kb/articles?limit=100`, {
        headers: {
          'X-Company-Id': companyKey || '1'
        }
      }).then(r => r.json());
      setArticles(data);
    } catch (err) {
      console.error('Failed to load KB articles:', err);
      alert(`Error loading articles: ${err.message}`);
    }
    setLoading(false);
  }

  function handleFormChange(field, value) {
    if (field === 'intents' || field === 'keywords') {
      // Convert comma-separated string to array
      setFormData(prev => ({
        ...prev,
        [field]: value.split(',').map(s => s.trim()).filter(s => s)
      }));
    } else {
      setFormData(prev => ({ ...prev, [field]: value }));
    }
  }

  async function handleSave() {
    if (!formData.title || !formData.content) {
      alert('Title and content required');
      return;
    }

    setLoading(true);
    try {
      if (editingId) {
        // Update
        await fetch(`http://localhost:3000/api/kb/articles/${editingId}`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'X-Company-Id': companyKey || '1'
          },
          body: JSON.stringify(formData)
        }).then(r => r.json());
        alert('✅ Article updated');
      } else {
        // Create
        await fetch(`http://localhost:3000/api/kb/articles`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Company-Id': companyKey || '1'
          },
          body: JSON.stringify(formData)
        }).then(r => r.json());
        alert('✅ Article created');
      }

      setFormData({ title: '', content: '', intents: [], keywords: [], category: '' });
      setEditingId(null);
      setShowForm(false);
      loadArticles();
    } catch (err) {
      console.error('Error saving article:', err);
      alert(`Error: ${err.message}`);
    }
    setLoading(false);
  }

  async function handleDelete(id) {
    if (!window.confirm('Delete this article? This cannot be undone.')) return;

    setLoading(true);
    try {
      await fetch(`http://localhost:3000/api/kb/articles/${id}`, {
        method: 'DELETE',
        headers: {
          'X-Company-Id': companyKey || '1'
        }
      });
      alert('✅ Article deleted');
      loadArticles();
    } catch (err) {
      console.error('Error deleting:', err);
      alert(`Error: ${err.message}`);
    }
    setLoading(false);
  }

  function handleEdit(article) {
    setFormData({
      title: article.title,
      content: article.content,
      intents: article.intents || [],
      keywords: article.keywords || [],
      category: article.category || ''
    });
    setEditingId(article.id);
    setShowForm(true);
  }

  function handleCancel() {
    setFormData({ title: '', content: '', intents: [], keywords: [], category: '' });
    setEditingId(null);
    setShowForm(false);
  }

  const categories = [...new Set(articles.map(a => a.category).filter(Boolean))];

  return (
    <div className="kb-management">
      <div className="kb-header">
        <h2>📚 Knowledge Base Articles</h2>
        <button 
          className="btn-primary" 
          onClick={() => setShowForm(!showForm)}
          disabled={loading}
        >
          {showForm ? '✕ Cancel' : '+ New Article'}
        </button>
      </div>

      {showForm && (
        <div className="kb-form">
          <h3>{editingId ? 'Edit Article' : 'Create New Article'}</h3>
          
          <input
            type="text"
            placeholder="Article Title"
            value={formData.title}
            onChange={(e) => handleFormChange('title', e.target.value)}
            className="form-input"
          />

          <textarea
            placeholder="Article Content (Markdown supported)"
            value={formData.content}
            onChange={(e) => handleFormChange('content', e.target.value)}
            rows={8}
            className="form-textarea"
          />

          <input
            type="text"
            placeholder="Intents (comma-separated: reset_password, account_access)"
            value={formData.intents.join(', ')}
            onChange={(e) => handleFormChange('intents', e.target.value)}
            className="form-input"
          />

          <input
            type="text"
            placeholder="Keywords (comma-separated: password, reset, forgot)"
            value={formData.keywords.join(', ')}
            onChange={(e) => handleFormChange('keywords', e.target.value)}
            className="form-input"
          />

          <select
            value={formData.category}
            onChange={(e) => handleFormChange('category', e.target.value)}
            className="form-select"
          >
            <option value="">Select Category</option>
            <option value="Account">Account</option>
            <option value="Billing">Billing</option>
            <option value="Technical">Technical</option>
            <option value="General">General</option>
          </select>

          <div className="form-buttons">
            <button 
              className="btn-primary" 
              onClick={handleSave}
              disabled={loading}
            >
              {loading ? 'Saving...' : 'Save Article'}
            </button>
            <button 
              className="btn-secondary" 
              onClick={handleCancel}
              disabled={loading}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      <div className="kb-filters">
        <input
          type="text"
          placeholder="Search articles..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          className="search-input"
        />
        {categories.length > 0 && (
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="filter-select"
          >
            <option value="">All Categories</option>
            {categories.map(cat => (
              <option key={cat} value={cat}>{cat}</option>
            ))}
          </select>
        )}
      </div>

      {loading && <p className="loading">Loading...</p>}

      <div className="kb-list">
        {filteredArticles.length === 0 ? (
          <p className="empty">No articles found. Create one to get started!</p>
        ) : (
          filteredArticles.map(article => (
            <div key={article.id} className="kb-card">
              <div className="kb-title">{article.title}</div>
              <div className="kb-preview">{article.content.substring(0, 100)}...</div>
              
              <div className="kb-meta">
                {article.category && <span className="badge">{article.category}</span>}
                {article.intents?.length > 0 && (
                  <span className="badge-secondary">{article.intents.length} intents</span>
                )}
                <span className="stats">
                  👁 {article.views} | 👍 {article.helpful_votes} | 👎 {article.unhelpful_votes}
                </span>
              </div>

              <div className="kb-actions">
                <button 
                  className="btn-small btn-edit" 
                  onClick={() => handleEdit(article)}
                  disabled={loading}
                >
                  ✎ Edit
                </button>
                <button 
                  className="btn-small btn-delete" 
                  onClick={() => handleDelete(article.id)}
                  disabled={loading}
                >
                  🗑 Delete
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      <div className="kb-stats">
        <div>Total Articles: <strong>{articles.length}</strong></div>
        <div>Total Views: <strong>{articles.reduce((sum, a) => sum + a.views, 0)}</strong></div>
        <div>Avg Helpful: <strong>{(articles.reduce((sum, a) => sum + a.helpful_votes, 0) / articles.length || 0).toFixed(1)}</strong></div>
      </div>
    </div>
  );
}
