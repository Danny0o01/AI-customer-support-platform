const STORAGE_KEY = 'helpdesk-widget-session-v1';

function readStorage() {
  if (typeof window === 'undefined') {
    return null;
  }

  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (error) {
    return null;
  }
}

function writeStorage(data) {
  if (typeof window === 'undefined') {
    return;
  }

  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch (error) {
    // ignore storage quota or browser privacy issues
  }
}

function removeStorage() {
  if (typeof window === 'undefined') {
    return;
  }

  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch (error) {
    // ignore removal errors
  }
}

function normalizeMessages(messages) {
  if (!Array.isArray(messages)) return [];
  return messages.filter((item) => item && typeof item.content === 'string' && item.content.trim().length > 0);
}

function loadWidgetSession() {
  const stored = readStorage();
  if (!stored) {
    return { sessionKey: null, companyKey: null, apiBaseUrl: null, wsBaseUrl: null, messages: [] };
  }

  return {
    sessionKey: stored.sessionKey || null,
    companyKey: stored.companyKey || null,
    apiBaseUrl: stored.apiBaseUrl || null,
    wsBaseUrl: stored.wsBaseUrl || null,
    messages: normalizeMessages(stored.messages),
  };
}

function saveWidgetSession(sessionState) {
  const next = {
    sessionKey: sessionState && sessionState.sessionKey ? sessionState.sessionKey : null,
    companyKey: sessionState && sessionState.companyKey ? sessionState.companyKey : null,
    apiBaseUrl: sessionState && sessionState.apiBaseUrl ? sessionState.apiBaseUrl : null,
    wsBaseUrl: sessionState && sessionState.wsBaseUrl ? sessionState.wsBaseUrl : null,
    messages: normalizeMessages(sessionState && Array.isArray(sessionState.messages) ? sessionState.messages : []),
  };

  if (!next.sessionKey && !next.messages.length) {
    removeStorage();
    return;
  }

  writeStorage(next);
}

function clearWidgetSession() {
  removeStorage();
}

module.exports = {
  STORAGE_KEY,
  loadWidgetSession,
  saveWidgetSession,
  clearWidgetSession,
  normalizeMessages,
};
