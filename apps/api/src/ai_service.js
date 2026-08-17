// Knowledge base stub for Step 5 AI service
// Step 6.5: Updated to use dynamic company-scoped KB from database
const KB = [
  {
    keywords: ['hours', 'open', 'closed', 'when'],
    answer: 'Our support hours are Monday-Friday 9AM-6PM EST, Saturday 10AM-4PM EST.'
  },
  {
    keywords: ['refund', 'money back', 'return'],
    answer: 'We offer 30-day refunds on all purchases. Please contact our refund team for details.'
  },
  {
    keywords: ['billing', 'charge', 'invoice', 'payment'],
    answer: 'For billing inquiries, please visit your account settings or contact our billing team.'
  },
  {
    keywords: ['hello', 'hi', 'help', 'support'],
    answer: 'Hello! How can I help you today?'
  },
  {
    keywords: ['thank', 'thanks', 'appreciate'],
    answer: 'You are welcome! Is there anything else I can help you with?'
  }
];

/**
 * Find KB answer based on user message keywords (company-scoped or fallback)
 * Step 6.5: Modified to accept company_id and query company's KB articles
 * @param {string} userMessage - The user's input
 * @param {number} companyId - The customer's company_id (optional)
 * @param {function} dbQuery - Database query function (optional)
 * @returns {object} - {confidence: number, answer: string, kb_sources: array}
 */
async function findAnswer(userMessage, companyId = null, dbQuery = null) {
  const lowerMsg = userMessage.toLowerCase();
  let bestMatch = null;
  let bestScore = 0;
  let kbSources = [];
  
  // Step 6.5: Try company KB first if companyId and dbQuery provided
  if (companyId && dbQuery) {
    try {
      const kbRes = await dbQuery(
        `SELECT id, title, content, tags FROM knowledge_base_articles 
         WHERE company_id = $1 AND is_active = true
         ORDER BY created_at DESC`,
        [companyId]
      );
      
      if (kbRes.rows.length > 0) {
        console.log(`[AI] Loading ${kbRes.rows.length} KB articles for company ${companyId}`);
        
        // Search through company KB articles
        for (const article of kbRes.rows) {
          let matchCount = 0;
          
          // Match against content
          if (article.content.toLowerCase().includes(lowerMsg.substring(0, 50)) ||
              lowerMsg.includes(article.title.toLowerCase().substring(0, 20))) {
            matchCount += 2;
          }
          
          // Match against title
          if (article.title.toLowerCase().includes(lowerMsg.substring(0, 30))) {
            matchCount += 3;
          }
          
          // Match against tags
          if (article.tags) {
            for (const tag of article.tags) {
              if (lowerMsg.includes(tag.toLowerCase())) {
                matchCount += 2;
              }
            }
          }
          
          // Look for keyword matches in title and content
          const titleWords = article.title.toLowerCase().split(/\s+/);
          const contentWords = article.content.toLowerCase().split(/\s+/);
          const messageWords = lowerMsg.split(/\s+/);
          
          for (const msgWord of messageWords) {
            if (msgWord.length > 3) { // Ignore short words
              for (const titleWord of titleWords) {
                if (titleWord.includes(msgWord) || msgWord.includes(titleWord)) {
                  matchCount++;
                }
              }
              // Check first 100 chars of content
              const contentPreview = contentWords.slice(0, 20).join(' ');
              if (contentPreview.includes(msgWord)) {
                matchCount++;
              }
            }
          }
          
          if (matchCount > bestScore) {
            bestScore = matchCount;
            bestMatch = {
              answer: article.content,
              source_id: article.id,
              source_title: article.title
            };
            kbSources = [{ id: article.id, title: article.title }];
          }
        }
        
        if (bestMatch) {
          const confidence = Math.min(bestScore / 3, 1.0);
          console.log(`[AI] Found company KB match: confidence=${confidence.toFixed(2)}, article=${bestMatch.source_title}`);
          return { confidence, answer: bestMatch.answer, kb_sources: kbSources };
        }
      }
    } catch (err) {
      console.error('[AI] Error querying company KB:', err.message);
      // Fall through to fallback KB
    }
  }
  
  // Fallback: Use built-in KB stub
  for (const entry of KB) {
    let matchCount = 0;
    for (const keyword of entry.keywords) {
      if (lowerMsg.includes(keyword.toLowerCase())) {
        matchCount++;
      }
    }
    
    if (matchCount > bestScore) {
      bestScore = matchCount;
      bestMatch = entry;
    }
  }

  if (bestMatch) {
    const confidence = Math.min(bestScore / 2, 1.0);
    return { confidence, answer: bestMatch.answer || bestMatch, kb_sources: kbSources };
  }

  return {
    confidence: 0,
    answer: 'I am not sure how to help with that. Please contact support for assistance.',
    kb_sources: []
  };
}


/**
 * Check if a message should escalate to human agent
 * @param {string} userMessage - The user's input
 * @param {number} confidence - Confidence score from findAnswer
 * @returns {object} - {shouldEscalate: boolean, reason: string, metadata: object}
 */
function checkEscalation(userMessage, confidence) {
  const lowerMsg = userMessage.toLowerCase();
  
  // Escalation keywords
  const humanRequestKeywords = ['human', 'agent', 'real person', 'representative', 'talk to someone'];
  const complaintKeywords = ['refund dispute', 'chargeback', 'legal', 'complaint', 'angry', 'sue'];
  
  // Check 1: User explicitly requesting human (check first for specificity)
  for (const keyword of humanRequestKeywords) {
    if (lowerMsg.includes(keyword)) {
      console.log(`[ESCALATION] User requested human: keyword "${keyword}" found`);
      return {
        shouldEscalate: true,
        reason: `User explicitly requested human agent: "${keyword}"`,
        metadata: {
          trigger: 'human_request',
          keyword: keyword
        }
      };
    }
  }
  
  // Check 2: Complaint/refund/legal keywords (check before confidence for specificity)
  for (const keyword of complaintKeywords) {
    if (lowerMsg.includes(keyword)) {
      console.log(`[ESCALATION] Complaint/legal keyword detected: "${keyword}"`);
      return {
        shouldEscalate: true,
        reason: `Complaint/legal matter detected: "${keyword}"`,
        metadata: {
          trigger: 'complaint_legal',
          keyword: keyword
        }
      };
    }
  }
  
  // Check 3: Low confidence (check last)
  if (confidence < 0.4) {
    console.log(`[ESCALATION] Low confidence: ${confidence.toFixed(2)}`);
    return {
      shouldEscalate: true,
      reason: `Low confidence (${confidence.toFixed(2)}) in AI response`,
      metadata: {
        trigger: 'low_confidence',
        confidence: confidence.toFixed(2)
      }
    };
  }
  
  // No escalation needed
  return {
    shouldEscalate: false,
    reason: null,
    metadata: {}
  };
}

module.exports = { findAnswer, checkEscalation };
