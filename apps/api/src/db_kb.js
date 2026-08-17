// apps/api/src/db_kb.js - KB Article CRUD & Relevance Scoring
// Phase 3: Knowledge Base Management

const db = require('./db');

class KBService {
  /**
   * Create a new KB article
   */
  static createArticle(companyId, { title, content, intents, keywords, category }) {
    return new Promise((resolve, reject) => {
      const stmt = db.prepare(`
        INSERT INTO kb_articles (company_id, title, content, intents, keywords, category)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      
      const result = stmt.run(
        companyId,
        title,
        content,
        JSON.stringify(intents || []),
        JSON.stringify(keywords || []),
        category || null
      );
      
      if (result.changes > 0) {
        resolve({
          id: result.lastID,
          company_id: companyId,
          title,
          content,
          intents,
          keywords,
          category,
          views: 0,
          helpful_votes: 0,
          unhelpful_votes: 0,
          created_at: new Date().toISOString()
        });
      } else {
        reject(new Error('Failed to create KB article'));
      }
    });
  }

  /**
   * Get all KB articles for a company
   */
  static getArticles(companyId, { limit = 50, offset = 0, search = '', category = null } = {}) {
    return new Promise((resolve, reject) => {
      let query = `
        SELECT id, company_id, title, content, intents, keywords, category, 
               views, helpful_votes, unhelpful_votes, created_at, updated_at
        FROM kb_articles
        WHERE company_id = ?
      `;
      const params = [companyId];

      if (search) {
        query += ` AND (title LIKE ? OR content LIKE ?)`;
        const searchTerm = `%${search}%`;
        params.push(searchTerm, searchTerm);
      }

      if (category) {
        query += ` AND category = ?`;
        params.push(category);
      }

      query += ` ORDER BY updated_at DESC LIMIT ? OFFSET ?`;
      params.push(limit, offset);

      try {
        const articles = db.prepare(query).all(...params);
        const parsed = articles.map(a => ({
          ...a,
          intents: JSON.parse(a.intents || '[]'),
          keywords: JSON.parse(a.keywords || '[]')
        }));
        resolve(parsed);
      } catch (err) {
        reject(err);
      }
    });
  }

  /**
   * Get single KB article by ID
   */
  static getArticle(articleId, companyId) {
    return new Promise((resolve, reject) => {
      try {
        const article = db.prepare(`
          SELECT id, company_id, title, content, intents, keywords, category,
                 views, helpful_votes, unhelpful_votes, created_at, updated_at
          FROM kb_articles
          WHERE id = ? AND company_id = ?
        `).get(articleId, companyId);

        if (!article) {
          return resolve(null);
        }

        resolve({
          ...article,
          intents: JSON.parse(article.intents || '[]'),
          keywords: JSON.parse(article.keywords || '[]')
        });
      } catch (err) {
        reject(err);
      }
    });
  }

  /**
   * Update KB article
   */
  static updateArticle(articleId, companyId, { title, content, intents, keywords, category }) {
    return new Promise((resolve, reject) => {
      try {
        const stmt = db.prepare(`
          UPDATE kb_articles
          SET title = ?, content = ?, intents = ?, keywords = ?, category = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ? AND company_id = ?
        `);

        const result = stmt.run(
          title,
          content,
          JSON.stringify(intents || []),
          JSON.stringify(keywords || []),
          category || null,
          articleId,
          companyId
        );

        if (result.changes > 0) {
          this.getArticle(articleId, companyId).then(resolve).catch(reject);
        } else {
          reject(new Error('Article not found or not updated'));
        }
      } catch (err) {
        reject(err);
      }
    });
  }

  /**
   * Delete KB article
   */
  static deleteArticle(articleId, companyId) {
    return new Promise((resolve, reject) => {
      try {
        const result = db.prepare(`
          DELETE FROM kb_articles
          WHERE id = ? AND company_id = ?
        `).run(articleId, companyId);

        if (result.changes > 0) {
          resolve({ deleted: true, id: articleId });
        } else {
          reject(new Error('Article not found'));
        }
      } catch (err) {
        reject(err);
      }
    });
  }

  /**
   * Increment view count for article
   */
  static incrementViews(articleId, companyId) {
    return new Promise((resolve, reject) => {
      try {
        db.prepare(`
          UPDATE kb_articles
          SET views = views + 1
          WHERE id = ? AND company_id = ?
        `).run(articleId, companyId);
        resolve();
      } catch (err) {
        reject(err);
      }
    });
  }

  /**
   * Record CSAT vote on KB article
   */
  static recordVote(articleId, companyId, helpful) {
    return new Promise((resolve, reject) => {
      try {
        const column = helpful ? 'helpful_votes' : 'unhelpful_votes';
        db.prepare(`
          UPDATE kb_articles
          SET ${column} = ${column} + 1
          WHERE id = ? AND company_id = ?
        `).run(articleId, companyId);
        resolve();
      } catch (err) {
        reject(err);
      }
    });
  }

  /**
   * KB Pack Algorithm: Find top 3 relevant KB articles for a session
   * Input: detected_intent, customer_message, confidence_score
   * Output: [{ id, title, content, relevance_score }]
   */
  static async getRelevantArticles(companyId, { intent, message, confidence }) {
    return new Promise((resolve, reject) => {
      try {
        const articles = db.prepare(`
          SELECT id, title, content, intents, keywords, views, helpful_votes, unhelpful_votes
          FROM kb_articles
          WHERE company_id = ?
        `).all(companyId);

        // Score each article
        const scored = articles.map(article => {
          const parsedIntents = JSON.parse(article.intents || '[]');
          const parsedKeywords = JSON.parse(article.keywords || '[]');

          let score = 0;

          // 1. Intent match (highest priority) = 100 points
          if (intent && parsedIntents.includes(intent)) {
            score += 100;
          }

          // 2. Keyword match in message (TF-IDF-like scoring)
          const messageLower = message.toLowerCase();
          const matchedKeywords = parsedKeywords.filter(k => 
            messageLower.includes(k.toLowerCase())
          );
          if (matchedKeywords.length > 0) {
            score += Math.min(90, 20 * matchedKeywords.length);
          }

          // 3. Popularity boost (helpful votes ratio)
          const totalVotes = article.helpful_votes + article.unhelpful_votes;
          if (totalVotes > 0) {
            const helpfulRatio = article.helpful_votes / totalVotes;
            score += helpfulRatio * 30; // Up to 30 points
          }

          // 4. Views as tiebreaker (min 0, max 10)
          score += Math.min(10, article.views / 100);

          return {
            id: article.id,
            title: article.title,
            content: article.content,
            intents: parsedIntents,
            keywords: parsedKeywords,
            relevance_score: Math.round(score),
            helpful_ratio: totalVotes > 0 ? (article.helpful_votes / totalVotes * 100).toFixed(0) : 0
          };
        });

        // Sort by relevance and take top 3
        const topArticles = scored
          .sort((a, b) => b.relevance_score - a.relevance_score)
          .slice(0, 3)
          .map(({ id, title, content, relevance_score, helpful_ratio }) => ({
            id,
            title,
            content,
            relevance_score,
            helpful_ratio,
            show_content: false // Frontend will toggle this
          }));

        resolve(topArticles);
      } catch (err) {
        reject(err);
      }
    });
  }

  /**
   * Test: Ensure KB has seed data for demo
   */
  static async seedDemoKBs(companyId) {
    try {
      // Check if already seeded
      const existing = db.prepare(`SELECT COUNT(*) as cnt FROM kb_articles WHERE company_id = ?`).get(companyId);
      if (existing.cnt > 0) return;

      const seeds = [
        {
          title: 'How to Reset Your Password',
          content: `# Resetting Your Password

1. Go to the login page
2. Click "Forgot Password?"
3. Enter your email address
4. Check your email for reset link
5. Click the link and create a new password
6. Log back in with new password

If you don't receive an email within 5 minutes, check your spam folder.`,
          intents: ['reset_password', 'account_access', 'forgot_password'],
          keywords: ['password', 'reset', 'forgot', 'cannot', 'login'],
          category: 'Account'
        },
        {
          title: 'Creating a New Account',
          content: `# How to Create an Account

1. Click "Sign Up" on our website
2. Enter your email address
3. Choose a strong password
4. Verify your email (check spam folder)
5. Complete your profile information
6. Start using our service!

Questions? Contact support@example.com`,
          intents: ['new_account', 'signup', 'registration'],
          keywords: ['account', 'create', 'sign', 'register', 'new'],
          category: 'Account'
        },
        {
          title: 'Billing & Payment FAQ',
          content: `# Billing Questions

## What payment methods do you accept?
- Credit cards (Visa, MasterCard, Amex)
- PayPal
- Bank transfer

## When am I charged?
- Monthly subscriptions charge on the same day each month
- Annual plans charged once per year

## How do I update my payment method?
1. Go to Billing Settings
2. Click "Update Payment Method"
3. Enter new card details
4. Click Save

## Can I get a refund?
We offer 30-day money-back guarantee on all subscriptions.`,
          intents: ['billing', 'payment', 'subscription', 'refund'],
          keywords: ['payment', 'billing', 'charge', 'refund', 'cost'],
          category: 'Billing'
        }
      ];

      for (const seed of seeds) {
        await this.createArticle(companyId, seed);
      }

      console.log(`✅ Seeded ${seeds.length} demo KB articles for company ${companyId}`);
    } catch (err) {
      console.error('Error seeding KB articles:', err);
    }
  }
}

module.exports = KBService;
