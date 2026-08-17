// Express-based API server for Step 2 (health, CORS, logging)
// Step 4: Chat session APIs (create, send message, get history)
// Step 5: AI service (knowledge base stub + reply storage)
// Step 6.5: Knowledge Base CRUD
// Step 7: Tenant isolation enforcement
// Step 8: WebSocket realtime messaging
const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const http = require('http');
const { WebSocketServer } = require('ws');
const { query, initTables } = require('./db');
const { findAnswer, checkEscalation } = require('./ai_service');

const app = express();

app.use(cors({
  origin: true,
  credentials: false,
  methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'X-Company-Id', 'X-Company-Key', 'X-Agent-Name']
}));
app.use(express.json());
app.use(morgan('dev'));

// Step 7: Helper function to extract company_id from request
function getCompanyIdFromRequest(req) {
  // Try header first (X-Company-Id)
  if (req.headers['x-company-id']) {
    return req.headers['x-company-id'];
  }
  // Fall back to request body
  if (req.body && req.body.company_id) {
    return req.body.company_id;
  }
  return null;
}

async function resolveRequestedCompanyId(req) {
  const directCompanyId = getCompanyIdFromRequest(req) || req.query.company_id;
  const companyKey =
    req.headers['x-company-key'] ||
    (req.body && (req.body.companyKey || req.body.company_key)) ||
    req.query.companyKey ||
    req.query.company_key;

  if (directCompanyId) {
    const normalizedCompanyId = String(directCompanyId);
    if (!/^\d+$/.test(normalizedCompanyId)) {
      return { companyId: null, error: 'invalid company_id', status: 400 };
    }

    if (companyKey) {
      const keyCompanyId = await getCompanyIdFromKey(companyKey);
      if (keyCompanyId && String(keyCompanyId) !== normalizedCompanyId) {
        return { companyId: null, error: 'company_id and companyKey do not match', status: 401 };
      }
    }

    const companyExists = await query('SELECT id FROM companies WHERE id = $1 LIMIT 1', [normalizedCompanyId]);
    if (companyExists.rows.length === 0) {
      return { companyId: null, error: 'company not found', status: 404 };
    }

    return { companyId: normalizedCompanyId, error: null, status: null };
  }

  if (companyKey) {
    const companyId = await getCompanyIdFromKey(companyKey);
    if (!companyId) {
      return { companyId: null, error: 'invalid companyKey', status: 401 };
    }
    return { companyId: String(companyId), error: null, status: null };
  }

  return {
    companyId: null,
    error: 'company_id required (body/header/query) or valid companyKey required',
    status: 400,
  };
}

// Step 6.5: Helper function to get company_id from companyKey (api_key)
async function getCompanyIdFromKey(companyKey) {
  if (!companyKey) {
    return null;
  }
  try {
    const result = await query(
      'SELECT id FROM companies WHERE api_key = $1',
      [companyKey]
    );
    return result.rows.length > 0 ? result.rows[0].id : null;
  } catch (err) {
    console.error('[KB] Error looking up company by key:', err.message);
    return null;
  }
}

// Step 7: Helper function to validate tenant access (without leaking session existence)
async function validateTenantAccess(sessionKey, requestedCompanyId) {
  if (!requestedCompanyId) {
    return { authorized: false, reason: 'company_id_missing' };
  }

  const sessionRes = await query(
    'SELECT company_id FROM chat_sessions WHERE session_key = $1',
    [sessionKey]
  );

  if (sessionRes.rows.length === 0) {
    // Don't leak session existence - return same error as unauthorized
    return { authorized: false, reason: 'not_found_or_unauthorized' };
  }

  const sessionCompanyId = sessionRes.rows[0].company_id;

  // Convert to string for comparison (in case one is int and one is string)
  if (String(sessionCompanyId) !== String(requestedCompanyId)) {
    console.log(`[TENANT ISOLATION] Unauthorized access attempt: session ${sessionKey} (company ${sessionCompanyId}) accessed as company ${requestedCompanyId}`);
    return { authorized: false, reason: 'tenant_mismatch' };
  }

  return { authorized: true, reason: null };
}

function getFirstName(name) {
  const trimmed = String(name || '').trim();
  if (!trimmed) return 'Agent';
  return trimmed.split(/\s+/)[0] || 'Agent';
}

const PERMISSION_CATALOG = [
  { key: 'can_view_all_conversations', group: 'Conversations', label: 'View all conversations' },
  { key: 'can_view_team_conversations', group: 'Conversations', label: 'View team conversations' },
  { key: 'can_assign_conversations', group: 'Conversations', label: 'Assign conversations' },
  { key: 'can_takeover_conversations', group: 'Conversations', label: 'Take over conversations' },
  { key: 'can_manage_agents', group: 'Administration', label: 'Manage agents' },
  { key: 'can_manage_roles', group: 'Administration', label: 'Manage roles and hierarchy' },
  { key: 'can_access_admin_workspace', group: 'Administration', label: 'Access admin workspace' },
  { key: 'can_view_analytics', group: 'Analytics', label: 'View analytics' },
  { key: 'can_manage_company_settings', group: 'Administration', label: 'Manage company settings' },
  { key: 'can_view_training_chats', group: 'Training', label: 'View training chats' },
  { key: 'can_join_training_sessions', group: 'Training', label: 'Join training sessions' },
  { key: 'can_reply_in_training_only', group: 'Training', label: 'Reply in training only' },
  { key: 'can_participate_training', group: 'Training', label: 'Participate in training' },
];

function normalizeRole(role) {
  const next = String(role || '').trim().toLowerCase();
  return next;
}

function normalizeRoleKey(roleKey) {
  const normalized = normalizeRole(roleKey);
  if (!normalized) return '';
  return normalized.replace(/[^a-z0-9_]/g, '_').replace(/^_+/, '').slice(0, 64);
}

function permissionExists(permissionKey) {
  return PERMISSION_CATALOG.some((p) => p.key === permissionKey);
}

async function getCompanyRoles(companyId, { includeInactive = false } = {}) {
  const rolesRes = await query(
    `SELECT id, company_id, role_key, role_name, description, reports_to_role_id, is_system, is_active, created_at, updated_at
     FROM company_roles
     WHERE company_id = $1
       AND ($2::boolean = true OR is_active = true)
     ORDER BY role_name ASC, id ASC`,
    [companyId, includeInactive]
  );

  const roleIds = rolesRes.rows.map((r) => r.id);
  if (!roleIds.length) return [];

  const permsRes = await query(
    `SELECT role_id, permission_key, is_allowed
     FROM role_permissions
     WHERE role_id = ANY($1::int[])`,
    [roleIds]
  );

  const managesRes = await query(
    `SELECT rmr.role_id, rmr.manageable_role_id, mr.role_key AS manageable_role_key, mr.role_name AS manageable_role_name
     FROM role_management_relationships rmr
     JOIN company_roles mr ON mr.id = rmr.manageable_role_id
     WHERE rmr.role_id = ANY($1::int[])`,
    [roleIds]
  );

  const permissionMap = new Map();
  for (const row of permsRes.rows) {
    const key = String(row.role_id);
    if (!permissionMap.has(key)) permissionMap.set(key, []);
    if (row.is_allowed) permissionMap.get(key).push(row.permission_key);
  }

  const managesMap = new Map();
  for (const row of managesRes.rows) {
    const key = String(row.role_id);
    if (!managesMap.has(key)) managesMap.set(key, []);
    managesMap.get(key).push({
      role_id: row.manageable_role_id,
      role_key: row.manageable_role_key,
      role_name: row.manageable_role_name,
    });
  }

  return rolesRes.rows.map((role) => ({
    ...role,
    permissions: permissionMap.get(String(role.id)) || [],
    manageable_roles: managesMap.get(String(role.id)) || [],
  }));
}

async function ensureDefaultCompanyRoles(companyId) {
  if (!companyId || !/^\d+$/.test(String(companyId))) {
    return;
  }

  const companyExists = await query('SELECT id FROM companies WHERE id = $1 LIMIT 1', [companyId]);
  if (companyExists.rows.length === 0) {
    return;
  }

  const existing = await query('SELECT COUNT(*)::int AS count FROM company_roles WHERE company_id = $1', [companyId]);
  if ((existing.rows[0]?.count || 0) > 0) {
    return;
  }

  await query(
    `INSERT INTO company_roles (company_id, role_key, role_name, description, is_system, is_active)
     VALUES
      ($1, 'company_admin', 'Company Admin', 'Top-level company authority.', true, true),
      ($1, 'manager', 'Manager', 'Operational leadership across teams.', true, true),
      ($1, 'ops', 'Operations', 'Operations-level supervision.', true, true),
      ($1, 'team_leader', 'Team Leader', 'Team-level supervision.', true, true),
      ($1, 'agent', 'Agent', 'Frontline support agent.', true, true)
     ON CONFLICT (company_id, role_key) DO NOTHING`,
    [companyId]
  );

  await query(
    `UPDATE company_roles r
     SET reports_to_role_id = parent.id,
         updated_at = NOW()
     FROM company_roles parent
     WHERE r.company_id = parent.company_id
       AND r.company_id = $1
       AND (
         (r.role_key = 'manager' AND parent.role_key = 'company_admin') OR
         (r.role_key = 'ops' AND parent.role_key = 'manager') OR
         (r.role_key = 'team_leader' AND parent.role_key = 'ops') OR
         (r.role_key = 'agent' AND parent.role_key = 'team_leader')
       )`,
    [companyId]
  );

  await query(
    `INSERT INTO role_management_relationships (role_id, manageable_role_id)
     SELECT actor.id, target.id
     FROM company_roles actor
     JOIN company_roles target ON target.company_id = actor.company_id
     WHERE actor.company_id = $1
       AND (
         (actor.role_key = 'company_admin' AND target.role_key IN ('company_admin','manager','ops','team_leader','agent')) OR
         (actor.role_key = 'manager' AND target.role_key IN ('ops','team_leader','agent')) OR
         (actor.role_key = 'ops' AND target.role_key IN ('team_leader','agent')) OR
         (actor.role_key = 'team_leader' AND target.role_key IN ('agent'))
       )
     ON CONFLICT (role_id, manageable_role_id) DO NOTHING`,
    [companyId]
  );
}

async function ensureCompanyRoleDefinitions(companyId) {
  await ensureDefaultCompanyRoles(companyId);
}

async function getCompanyRoleDefinitions(companyId, { includeInactive = false } = {}) {
  return getCompanyRoles(companyId, { includeInactive });
}

async function getCompanyTeams(companyId) {
  const result = await query(
    `SELECT id, company_id, name, created_at, updated_at
     FROM teams
     WHERE company_id = $1
     ORDER BY name ASC, id ASC`,
    [companyId]
  );
  return result.rows;
}

async function ensureCompanyDefaultHierarchy(companyId) {
  if (!companyId || !/^\d+$/.test(String(companyId))) {
    return;
  }

  await query(
    `INSERT INTO company_hierarchy_nodes (company_id, parent_id, node_type, name, display_label, is_active)
     SELECT $1, NULL, 'operation', 'Operations', 'Operation', true
     WHERE NOT EXISTS (
       SELECT 1 FROM company_hierarchy_nodes
       WHERE company_id = $1 AND parent_id IS NULL AND node_type = 'operation' AND name = 'Operations'
     )`,
    [companyId]
  );

  const existingTeams = await query(
    `SELECT t.id, t.name
     FROM teams t
     LEFT JOIN company_hierarchy_nodes h ON h.company_id = t.company_id
       AND h.parent_id = (
         SELECT id FROM company_hierarchy_nodes
         WHERE company_id = t.company_id AND parent_id IS NULL AND node_type = 'operation' AND name = 'Operations'
         LIMIT 1
       )
       AND h.node_type = 'team'
       AND h.name = t.name
     WHERE t.company_id = $1 AND h.id IS NULL`,
    [companyId]
  );

  const operationId = await query(
    `SELECT id FROM company_hierarchy_nodes
     WHERE company_id = $1 AND parent_id IS NULL AND node_type = 'operation' AND name = 'Operations'
     LIMIT 1`,
    [companyId]
  );

  if (!operationId.rows[0]) {
    return;
  }

  const operationParentId = operationId.rows[0].id;
  for (const team of existingTeams.rows) {
    await query(
      `INSERT INTO company_hierarchy_nodes (company_id, parent_id, node_type, name, display_label, is_active)
       VALUES ($1, $2, 'team', $3, 'Team', true)
       ON CONFLICT (company_id, parent_id, node_type, name) DO NOTHING`,
      [companyId, operationParentId, team.name]
    );
  }
}

async function getCompanyHierarchy(companyId) {
  const result = await query(
    `SELECT h.id,
            h.company_id,
            h.parent_id,
            h.node_type,
            h.name,
            h.display_label,
            h.leader_agent_id,
            h.is_active,
            h.created_at,
            h.updated_at,
            parent.name AS parent_name,
            leader.name AS leader_name
     FROM company_hierarchy_nodes h
     LEFT JOIN company_hierarchy_nodes parent ON parent.id = h.parent_id
     LEFT JOIN agents leader ON leader.id = h.leader_agent_id
     WHERE h.company_id = $1
       AND h.is_active = true
     ORDER BY h.parent_id NULLS FIRST, h.node_type ASC, h.name ASC`,
    [companyId]
  );
  return result.rows;
}

function canRoleManageTarget(actorRoleId, targetRoleId, roleDefinitions) {
  if (!actorRoleId || !targetRoleId) return false;
  const actor = roleDefinitions.find((r) => Number(r.id) === Number(actorRoleId) && r.is_active);
  if (!actor) return false;
  const manageable = Array.isArray(actor.manageable_roles) ? actor.manageable_roles : [];
  return manageable.some((r) => Number(r.role_id) === Number(targetRoleId));
}

async function resolveAgentRecord(req, requestedCompanyId) {
  const agentName =
    req.headers['x-agent-name'] ||
    req.query.agent_name ||
    req.query.agentName ||
    (req.body && (req.body.agent_name || req.body.agentName)) ||
    '';

  const trimmedName = String(agentName || '').trim();
  if (!requestedCompanyId || !trimmedName) {
    return null;
  }

  await ensureCompanyRoleDefinitions(requestedCompanyId);

  const normalizedName = trimmedName.replace(/\s+/g, '').toLowerCase();

  const result = await query(
    `SELECT a.id,
            a.company_id,
            a.name,
            a.email,
            a.role,
            a.role_id,
            a.team_name,
            a.team_id,
            a.ops_id,
            a.manager_id,
            a.is_active,
            c.name AS company_name,
            c.api_key,
            cr.role_key,
            cr.role_name
     FROM agents a
     JOIN companies c ON c.id = a.company_id
     LEFT JOIN company_roles cr ON cr.id = a.role_id
     WHERE a.company_id = $1
       AND (
         LOWER(a.name) = LOWER($2)
         OR LOWER(REPLACE(a.name, ' ', '')) = LOWER($3)
       )
       AND a.is_active = true
     LIMIT 1`,
    [requestedCompanyId, trimmedName, normalizedName]
  );

  const row = result.rows[0] || null;
  if (!row) return null;

  if (!row.role_id) {
    const fallbackRoleKey = normalizeRoleKey(row.role || 'agent');
    const roleRes = await query(
      `SELECT id, role_key, role_name FROM company_roles WHERE company_id = $1 AND role_key = $2 LIMIT 1`,
      [requestedCompanyId, fallbackRoleKey]
    );
    if (roleRes.rows[0]) {
      row.role_id = roleRes.rows[0].id;
      row.role_key = roleRes.rows[0].role_key;
      row.role_name = roleRes.rows[0].role_name;
      await query('UPDATE agents SET role_id = $2 WHERE id = $1', [row.id, row.role_id]);
    }
  }

  const permsRes = await query(
    `SELECT permission_key
     FROM role_permissions
     WHERE role_id = $1 AND is_allowed = true`,
    [row.role_id || 0]
  );

  row.permissions = permsRes.rows.map((p) => p.permission_key);
  row.can_access_admin_workspace = row.permissions.includes('can_access_admin_workspace');
  return row;
}

function agentHasPermission(agent, permissionKey) {
  const permissions = Array.isArray(agent?.permissions) ? agent.permissions : [];
  return permissions.includes(permissionKey);
}

async function resolveHierarchyScope(companyId, agent) {
  const roleKey = normalizeRoleKey(agent?.role_key || agent?.role || '');
  if (!roleKey || ['company_admin', 'manager'].includes(roleKey)) {
    return { teamIds: null, operationIds: null };
  }

  const teamId = agent?.team_id ? Number(agent.team_id) : null;
  const teamName = String(agent?.team_name || '').trim();

  if (roleKey === 'team_leader' || roleKey === 'agent') {
    const ids = [];
    if (Number.isInteger(teamId) && teamId > 0) ids.push(teamId);
    if (teamName) {
      const teamMatch = await query(
        `SELECT id FROM company_hierarchy_nodes
         WHERE company_id = $1 AND name = $2 AND is_active = true AND node_type IN ('team', 'department', 'region', 'branch', 'pod', 'campaign')
         LIMIT 1`,
        [companyId, teamName]
      );
      if (teamMatch.rows[0]?.id) ids.push(Number(teamMatch.rows[0].id));
    }
    return { teamIds: [...new Set(ids.filter((value) => Number.isInteger(value) && value > 0))], operationIds: null };
  }

  if (roleKey === 'ops') {
    const operationIds = [];
    if (agent?.ops_id) operationIds.push(Number(agent.ops_id));
    if (teamId) {
      const teamLookup = await query(
        `SELECT parent_id FROM company_hierarchy_nodes
         WHERE company_id = $1 AND id = $2 AND is_active = true LIMIT 1`,
        [companyId, teamId]
      );
      const parentId = teamLookup.rows[0]?.parent_id;
      if (parentId) operationIds.push(Number(parentId));
    }
    if (teamName) {
      const teamLookup = await query(
        `SELECT parent_id FROM company_hierarchy_nodes
         WHERE company_id = $1 AND name = $2 AND is_active = true AND node_type IN ('team', 'department', 'region', 'branch', 'pod', 'campaign')
         LIMIT 1`,
        [companyId, teamName]
      );
      if (teamLookup.rows[0]?.parent_id) operationIds.push(Number(teamLookup.rows[0].parent_id));
    }
    return { teamIds: null, operationIds: [...new Set(operationIds.filter((value) => Number.isInteger(value) && value > 0))] };
  }

  return { teamIds: null, operationIds: null };
}

async function requirePermission(req, requestedCompanyId, permissionKey) {
  await ensureCompanyRoleDefinitions(requestedCompanyId);
  const agent = await resolveAgentRecord(req, requestedCompanyId);
  if (!agent) {
    return { ok: false, status: 401, error: 'agent authentication required' };
  }

  if (!agentHasPermission(agent, permissionKey)) {
    return { ok: false, status: 403, error: 'insufficient permissions', agent };
  }

  return { ok: true, agent };
}

async function requireAnyPermission(req, requestedCompanyId, permissionKeys) {
  await ensureCompanyRoleDefinitions(requestedCompanyId);
  const agent = await resolveAgentRecord(req, requestedCompanyId);
  if (!agent) {
    return { ok: false, status: 401, error: 'agent authentication required' };
  }

  if (!permissionKeys.some((key) => agentHasPermission(agent, key))) {
    return { ok: false, status: 403, error: 'insufficient permissions', agent };
  }

  return { ok: true, agent };
}

async function replaceRolePermissions(roleId, permissionKeys) {
  const normalized = Array.from(new Set((permissionKeys || []).map((key) => String(key).trim()).filter((key) => permissionExists(key))));
  await query('DELETE FROM role_permissions WHERE role_id = $1', [roleId]);
  for (const permissionKey of normalized) {
    await query(
      `INSERT INTO role_permissions (role_id, permission_key, is_allowed)
       VALUES ($1, $2, true)
       ON CONFLICT (role_id, permission_key) DO UPDATE SET is_allowed = EXCLUDED.is_allowed`,
      [roleId, permissionKey]
    );
  }
}

async function replaceRoleManageTargets(roleId, manageableRoleIds, companyId) {
  const roleIds = Array.from(new Set((manageableRoleIds || []).map((value) => Number(value)).filter((value) => Number.isInteger(value) && value > 0)));
  if (roleIds.length) {
    const valid = await query(
      `SELECT id FROM company_roles WHERE company_id = $1 AND id = ANY($2::int[]) AND is_active = true`,
      [companyId, roleIds]
    );
    const validIds = valid.rows.map((r) => r.id);
    await query('DELETE FROM role_management_relationships WHERE role_id = $1', [roleId]);
    for (const manageableRoleId of validIds) {
      await query(
        `INSERT INTO role_management_relationships (role_id, manageable_role_id)
         VALUES ($1, $2)
         ON CONFLICT (role_id, manageable_role_id) DO NOTHING`,
        [roleId, manageableRoleId]
      );
    }
    return;
  }

  await query('DELETE FROM role_management_relationships WHERE role_id = $1', [roleId]);
}

async function ensureCompanySettings(companyId) {
  await query(
    `INSERT INTO company_settings (company_id)
     VALUES ($1)
     ON CONFLICT (company_id) DO NOTHING`,
    [companyId]
  );
}

async function getAgentWorkloadSnapshot(companyId, agentId) {
  const settingsRes = await query(
    `SELECT max_active_chats_per_agent, max_pending_escalations_per_agent
     FROM company_settings
     WHERE company_id = $1
     LIMIT 1`,
    [companyId]
  );

  const settings = settingsRes.rows[0] || {};
  const maxActive = Number(settings.max_active_chats_per_agent || 5);
  const maxPending = Number(settings.max_pending_escalations_per_agent || 5);

  const activeRes = await query(
    `SELECT COUNT(*)::int AS count
     FROM chat_sessions
     WHERE company_id = $1 AND assigned_agent_id = $2 AND status = 'open'`,
    [companyId, agentId]
  );

  const pendingRes = await query(
    `SELECT COUNT(*)::int AS count
     FROM chat_sessions
     WHERE company_id = $1 AND assigned_agent_id = $2 AND status = 'escalated'`,
    [companyId, agentId]
  );

  return {
    activeCount: Number(activeRes.rows[0]?.count || 0),
    pendingCount: Number(pendingRes.rows[0]?.count || 0),
    maxActiveChats: maxActive,
    maxPendingEscalations: maxPending,
  };
}

async function findNextAvailableAgentForCompany(companyId, { teamName = '', operationName = '', sessionKey = '' } = {}) {
  await ensureCompanySettings(companyId);

  const settingsRes = await query(
    `SELECT routing_strategy, max_active_chats_per_agent, max_pending_escalations_per_agent
     FROM company_settings
     WHERE company_id = $1
     LIMIT 1`,
    [companyId]
  );
  const settings = settingsRes.rows[0] || {};
  const routingStrategy = String(settings.routing_strategy || 'round_robin').toLowerCase();
  const maxActiveLimit = Number(settings.max_active_chats_per_agent || 5);
  const maxPendingLimit = Number(settings.max_pending_escalations_per_agent || 5);

  const baseQuery = `
    SELECT a.id, a.name, a.team_name, a.role
    FROM agents a
    WHERE a.company_id = $1
      AND a.is_active = true
      AND (LOWER(COALESCE(a.team_name, '')) = LOWER($2) OR LOWER(COALESCE(a.team_name, '')) = LOWER($3) OR $2 = '' OR $3 = '')
  `;

  const teamMatch = String(teamName || '').trim();
  const operationMatch = String(operationName || '').trim();
  const candidateRows = await query(baseQuery, [companyId, teamMatch, operationMatch]);
  const candidates = candidateRows.rows || [];

  const eligible = [];
  for (const candidate of candidates) {
    const snapshot = await getAgentWorkloadSnapshot(companyId, candidate.id);
    if (snapshot.activeCount >= maxActiveLimit || snapshot.pendingCount >= maxPendingLimit) {
      continue;
    }
    eligible.push({
      ...candidate,
      workload: snapshot,
      priority: (candidate.team_name && teamMatch && candidate.team_name.toLowerCase() === teamMatch.toLowerCase()) ? 2 : 1,
    });
  }

  if (!eligible.length) {
    return null;
  }

  if (routingStrategy === 'least_busy') {
    eligible.sort((a, b) => (a.workload.activeCount + a.workload.pendingCount) - (b.workload.activeCount + b.workload.pendingCount));
  } else if (routingStrategy === 'priority_first') {
    eligible.sort((a, b) => b.priority - a.priority || (a.workload.activeCount + a.workload.pendingCount) - (b.workload.activeCount + b.workload.pendingCount));
  } else {
    eligible.sort((a, b) => b.priority - a.priority || String(a.name).localeCompare(String(b.name)));
  }

  return eligible[0];
}

async function recordAuditLog(companyId, actorAgentId, action, resourceType, resourceId, oldValue, newValue, req) {
  await query(
    `INSERT INTO audit_log
     (company_id, actor_agent_id, action, resource_type, resource_id, old_value, new_value, ip_address)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      companyId,
      actorAgentId || null,
      action,
      resourceType,
      resourceId || null,
      oldValue ? JSON.stringify(oldValue) : null,
      newValue ? JSON.stringify(newValue) : null,
      req.ip || req.headers['x-forwarded-for'] || null,
    ]
  );
}

app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.get('/api/agent/profile', async (req, res) => {
  try {
    const resolved = await resolveRequestedCompanyId(req);
    const requestedCompanyId = resolved.companyId;

    if (!requestedCompanyId) {
      return res.status(resolved.status).json({ error: resolved.error });
    }

    const agent = await resolveAgentRecord(req, requestedCompanyId);
    if (!agent) {
      return res.status(404).json({ error: 'agent not found' });
    }

    res.json({
      id: agent.id,
      company_id: agent.company_id,
      company_name: agent.company_name,
      company_key: agent.api_key,
      name: agent.name,
      email: agent.email,
      role: agent.role_key || agent.role,
      role_id: agent.role_id,
      role_key: agent.role_key || agent.role,
      role_name: agent.role_name || agent.role || 'Role',
      permissions: agent.permissions || [],
      can_access_admin_workspace: !!agent.can_access_admin_workspace,
      team_name: agent.team_name,
      team_id: agent.team_id,
      ops_id: agent.ops_id,
      manager_id: agent.manager_id,
      is_active: agent.is_active,
    });
  } catch (err) {
    console.error('GET /api/agent/profile error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/teams', async (req, res) => {
  try {
    const resolved = await resolveRequestedCompanyId(req);
    const requestedCompanyId = resolved.companyId;
    if (!requestedCompanyId) {
      return res.status(resolved.status).json({ error: resolved.error });
    }

    const auth = await requirePermission(req, requestedCompanyId, 'can_manage_agents');
    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error });
    }

    const teams = await getCompanyTeams(requestedCompanyId);
    res.json({ teams, current_agent: auth.agent });
  } catch (err) {
    console.error('GET /api/admin/teams error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/teams', async (req, res) => {
  try {
    const resolved = await resolveRequestedCompanyId(req);
    const requestedCompanyId = resolved.companyId;
    if (!requestedCompanyId) {
      return res.status(resolved.status).json({ error: resolved.error });
    }

    const auth = await requirePermission(req, requestedCompanyId, 'can_manage_agents');
    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error });
    }

    const name = String(req.body?.name || '').trim();
    if (!name) {
      return res.status(400).json({ error: 'team name is required' });
    }

    const insert = await query(
      `INSERT INTO teams (company_id, name, updated_at)
       VALUES ($1, $2, NOW())
       ON CONFLICT (company_id, name) DO UPDATE
       SET updated_at = NOW()
       RETURNING id, company_id, name, created_at, updated_at`,
      [requestedCompanyId, name]
    );

    await recordAuditLog(
      requestedCompanyId,
      auth.agent.id,
      'team.created',
      'team',
      String(insert.rows[0].id),
      null,
      insert.rows[0],
      req
    );

    res.status(201).json({ team: insert.rows[0] });
  } catch (err) {
    console.error('POST /api/admin/teams error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/admin/teams/:teamId', async (req, res) => {
  try {
    const resolved = await resolveRequestedCompanyId(req);
    const requestedCompanyId = resolved.companyId;
    const teamId = Number(req.params.teamId);
    if (!requestedCompanyId) {
      return res.status(resolved.status).json({ error: resolved.error });
    }
    if (!Number.isInteger(teamId) || teamId <= 0) {
      return res.status(400).json({ error: 'invalid teamId' });
    }

    const auth = await requirePermission(req, requestedCompanyId, 'can_manage_agents');
    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error });
    }

    const previous = await query(
      `SELECT id, company_id, name FROM teams WHERE id = $1 AND company_id = $2 LIMIT 1`,
      [teamId, requestedCompanyId]
    );
    if (!previous.rows.length) {
      return res.status(404).json({ error: 'team not found' });
    }

    const nextName = String(req.body?.name || previous.rows[0].name).trim();
    if (!nextName) {
      return res.status(400).json({ error: 'team name is required' });
    }

    const updated = await query(
      `UPDATE teams
       SET name = $3, updated_at = NOW()
       WHERE id = $1 AND company_id = $2
       RETURNING id, company_id, name, created_at, updated_at`,
      [teamId, requestedCompanyId, nextName]
    );

    await recordAuditLog(
      requestedCompanyId,
      auth.agent.id,
      'team.updated',
      'team',
      String(teamId),
      previous.rows[0],
      updated.rows[0],
      req
    );

    res.json({ team: updated.rows[0] });
  } catch (err) {
    console.error('PUT /api/admin/teams/:teamId error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/admin/teams/:teamId', async (req, res) => {
  try {
    const resolved = await resolveRequestedCompanyId(req);
    const requestedCompanyId = resolved.companyId;
    const teamId = Number(req.params.teamId);
    if (!requestedCompanyId) {
      return res.status(resolved.status).json({ error: resolved.error });
    }
    if (!Number.isInteger(teamId) || teamId <= 0) {
      return res.status(400).json({ error: 'invalid teamId' });
    }

    const auth = await requirePermission(req, requestedCompanyId, 'can_manage_agents');
    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error });
    }

    const previous = await query(
      `SELECT id, company_id, name FROM teams WHERE id = $1 AND company_id = $2 LIMIT 1`,
      [teamId, requestedCompanyId]
    );
    if (!previous.rows.length) {
      return res.status(404).json({ error: 'team not found' });
    }

    const activeAgents = await query(
      `SELECT COUNT(*)::int AS count FROM agents WHERE company_id = $1 AND team_id = $2 AND is_active = true`,
      [requestedCompanyId, teamId]
    );
    if ((activeAgents.rows[0]?.count || 0) > 0) {
      return res.status(400).json({ error: 'team is assigned to active users' });
    }

    await query(`DELETE FROM teams WHERE id = $1 AND company_id = $2`, [teamId, requestedCompanyId]);

    await recordAuditLog(
      requestedCompanyId,
      auth.agent.id,
      'team.deleted',
      'team',
      String(teamId),
      previous.rows[0],
      { ...previous.rows[0], deleted: true },
      req
    );

    res.json({ ok: true });
  } catch (err) {
    console.error('DELETE /api/admin/teams/:teamId error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/hierarchy', async (req, res) => {
  try {
    const resolved = await resolveRequestedCompanyId(req);
    const requestedCompanyId = resolved.companyId;

    if (!requestedCompanyId) {
      return res.status(resolved.status).json({ error: resolved.error });
    }

    const auth = await requirePermission(req, requestedCompanyId, 'can_manage_roles');
    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error });
    }

    await ensureCompanyDefaultHierarchy(requestedCompanyId);
    const hierarchy = await getCompanyHierarchy(requestedCompanyId);

    res.json({
      hierarchy,
      operation_label: 'Operation',
      current_agent: auth.agent,
    });
  } catch (err) {
    console.error('GET /api/admin/hierarchy error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/hierarchy', async (req, res) => {
  try {
    const resolved = await resolveRequestedCompanyId(req);
    const requestedCompanyId = resolved.companyId;

    if (!requestedCompanyId) {
      return res.status(resolved.status).json({ error: resolved.error });
    }

    const auth = await requirePermission(req, requestedCompanyId, 'can_manage_roles');
    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error });
    }

    const nodeType = String(req.body?.node_type || 'team').trim().toLowerCase();
    const name = String(req.body?.name || '').trim();
    const parentId = req.body?.parent_id ? Number(req.body.parent_id) : null;
    const displayLabel = String(req.body?.display_label || nodeType || 'Team').trim() || 'Team';
    const leaderAgentId = req.body?.leader_agent_id ? Number(req.body.leader_agent_id) : null;

    if (!name) {
      return res.status(400).json({ error: 'hierarchy node name is required' });
    }
    if (!['team', 'operation', 'department', 'region', 'branch', 'pod', 'campaign'].includes(nodeType)) {
      return res.status(400).json({ error: 'unsupported hierarchy node_type' });
    }
    if (parentId && !Number.isInteger(parentId)) {
      return res.status(400).json({ error: 'invalid parent_id' });
    }
    if (leaderAgentId !== null && (!Number.isInteger(leaderAgentId) || leaderAgentId <= 0)) {
      return res.status(400).json({ error: 'invalid leader_agent_id' });
    }

    const parentCheck = parentId
      ? await query('SELECT id FROM company_hierarchy_nodes WHERE id = $1 AND company_id = $2 LIMIT 1', [parentId, requestedCompanyId])
      : { rows: [{ id: null }] };

    if (parentId && parentCheck.rows.length === 0) {
      return res.status(404).json({ error: 'parent hierarchy node not found' });
    }

    if (leaderAgentId) {
      const leaderCheck = await query(
        'SELECT id FROM agents WHERE id = $1 AND company_id = $2 AND is_active = true LIMIT 1',
        [leaderAgentId, requestedCompanyId]
      );
      if (leaderCheck.rows.length === 0) {
        return res.status(400).json({ error: 'leader agent not found for this company' });
      }
    }

    const created = await query(
      `INSERT INTO company_hierarchy_nodes (company_id, parent_id, node_type, name, display_label, leader_agent_id, is_active, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, true, NOW())
       ON CONFLICT (company_id, parent_id, node_type, name) DO UPDATE SET updated_at = NOW(), leader_agent_id = EXCLUDED.leader_agent_id
       RETURNING *`,
      [requestedCompanyId, parentId || null, nodeType, name, displayLabel, leaderAgentId || null]
    );

    await recordAuditLog(
      requestedCompanyId,
      auth.agent.id,
      'hierarchy.created',
      'hierarchy_node',
      String(created.rows[0].id),
      null,
      created.rows[0],
      req
    );

    res.status(201).json({ node: created.rows[0] });
  } catch (err) {
    console.error('POST /api/admin/hierarchy error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/admin/hierarchy/:nodeId', async (req, res) => {
  try {
    const { nodeId } = req.params;
    const resolved = await resolveRequestedCompanyId(req);
    const requestedCompanyId = resolved.companyId;

    if (!requestedCompanyId) {
      return res.status(resolved.status).json({ error: resolved.error });
    }

    const auth = await requirePermission(req, requestedCompanyId, 'can_manage_roles');
    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error });
    }

    const current = await query(
      'SELECT * FROM company_hierarchy_nodes WHERE id = $1 AND company_id = $2 LIMIT 1',
      [nodeId, requestedCompanyId]
    );

    if (current.rows.length === 0) {
      return res.status(404).json({ error: 'hierarchy node not found' });
    }

    const prev = current.rows[0];
    const nodeType = String(req.body?.node_type || prev.node_type || 'team').trim().toLowerCase();
    const name = String(req.body?.name || prev.name || '').trim();
    const parentId = req.body?.parent_id !== undefined ? (req.body.parent_id ? Number(req.body.parent_id) : null) : prev.parent_id;
    const displayLabel = String(req.body?.display_label || prev.display_label || nodeType || 'Team').trim() || 'Team';
    const leaderAgentId = req.body?.leader_agent_id !== undefined ? (req.body.leader_agent_id ? Number(req.body.leader_agent_id) : null) : prev.leader_agent_id;

    if (!name) {
      return res.status(400).json({ error: 'hierarchy node name is required' });
    }
    if (!['team', 'operation', 'department', 'region', 'branch', 'pod', 'campaign'].includes(nodeType)) {
      return res.status(400).json({ error: 'unsupported hierarchy node_type' });
    }
    if (parentId !== null && (!Number.isInteger(parentId) || parentId <= 0)) {
      return res.status(400).json({ error: 'invalid parent_id' });
    }
    if (leaderAgentId !== null && (!Number.isInteger(leaderAgentId) || leaderAgentId <= 0)) {
      return res.status(400).json({ error: 'invalid leader_agent_id' });
    }

    if (parentId !== null && Number(parentId) === Number(nodeId)) {
      return res.status(400).json({ error: 'node cannot be its own parent' });
    }

    if (parentId !== null) {
      const parentCheck = await query(
        'SELECT id FROM company_hierarchy_nodes WHERE id = $1 AND company_id = $2 LIMIT 1',
        [parentId, requestedCompanyId]
      );
      if (parentCheck.rows.length === 0) {
        return res.status(404).json({ error: 'parent hierarchy node not found' });
      }
    }

    if (leaderAgentId !== null) {
      const leaderCheck = await query(
        'SELECT id FROM agents WHERE id = $1 AND company_id = $2 AND is_active = true LIMIT 1',
        [leaderAgentId, requestedCompanyId]
      );
      if (leaderCheck.rows.length === 0) {
        return res.status(400).json({ error: 'leader agent not found for this company' });
      }
    }

    const updated = await query(
      `UPDATE company_hierarchy_nodes
       SET parent_id = $3,
           node_type = $4,
           name = $5,
           display_label = $6,
           leader_agent_id = $7,
           is_active = true,
           updated_at = NOW()
       WHERE id = $1 AND company_id = $2
       RETURNING *`,
      [nodeId, requestedCompanyId, parentId, nodeType, name, displayLabel, leaderAgentId]
    );

    await recordAuditLog(
      requestedCompanyId,
      auth.agent.id,
      'hierarchy.updated',
      'hierarchy_node',
      String(nodeId),
      prev,
      updated.rows[0],
      req
    );

    res.json({ node: updated.rows[0] });
  } catch (err) {
    console.error('PUT /api/admin/hierarchy/:nodeId error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/admin/hierarchy/:nodeId', async (req, res) => {
  try {
    const { nodeId } = req.params;
    const resolved = await resolveRequestedCompanyId(req);
    const requestedCompanyId = resolved.companyId;

    if (!requestedCompanyId) {
      return res.status(resolved.status).json({ error: resolved.error });
    }

    const auth = await requirePermission(req, requestedCompanyId, 'can_manage_roles');
    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error });
    }

    const previous = await query(
      'SELECT * FROM company_hierarchy_nodes WHERE id = $1 AND company_id = $2 LIMIT 1',
      [nodeId, requestedCompanyId]
    );

    if (previous.rows.length === 0) {
      return res.status(404).json({ error: 'hierarchy node not found' });
    }

    await query(
      'UPDATE company_hierarchy_nodes SET is_active = false, updated_at = NOW() WHERE id = $1 AND company_id = $2',
      [nodeId, requestedCompanyId]
    );

    await recordAuditLog(
      requestedCompanyId,
      auth.agent.id,
      'hierarchy.deleted',
      'hierarchy_node',
      String(nodeId),
      previous.rows[0],
      { ...previous.rows[0], is_active: false },
      req
    );

    res.json({ ok: true });
  } catch (err) {
    console.error('DELETE /api/admin/hierarchy/:nodeId error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/agent/workload', async (req, res) => {
  try {
    const requestedCompanyId = getCompanyIdFromRequest(req);
    if (!requestedCompanyId) {
      return res.status(400).json({ error: 'company_id required (in body or X-Company-Id header)' });
    }

    const agentName = req.headers['x-agent-name'] || req.query.agent_name || req.query.agentName || (req.body && (req.body.agent_name || req.body.agentName)) || '';
    const trimmedName = String(agentName || '').trim();
    if (!trimmedName) {
      return res.status(400).json({ error: 'agent_name required' });
    }

    const agentRow = await query(
      `SELECT id FROM agents WHERE company_id = $1 AND LOWER(name) = LOWER($2) AND is_active = true LIMIT 1`,
      [requestedCompanyId, trimmedName]
    );

    if (!agentRow.rows[0]) {
      return res.status(404).json({ error: 'agent not found' });
    }

    const snapshot = await getAgentWorkloadSnapshot(requestedCompanyId, agentRow.rows[0].id);
    res.json({ snapshot });
  } catch (err) {
    console.error('GET /api/agent/workload error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/settings', async (req, res) => {
  try {
    const resolved = await resolveRequestedCompanyId(req);
    const requestedCompanyId = resolved.companyId;

    if (!requestedCompanyId) {
      return res.status(resolved.status).json({ error: resolved.error });
    }

    const auth = await requirePermission(req, requestedCompanyId, 'can_access_admin_workspace');
    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error });
    }

    await ensureCompanySettings(requestedCompanyId);

    const result = await query(
      `SELECT cs.*, c.name AS company_name, c.api_key AS company_key
       FROM company_settings cs
       JOIN companies c ON c.id = cs.company_id
       WHERE cs.company_id = $1
       LIMIT 1`,
      [requestedCompanyId]
    );

    res.json({ settings: result.rows[0], agent: auth.agent });
  } catch (err) {
    console.error('GET /api/admin/settings error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/admin/settings', async (req, res) => {
  try {
    const resolved = await resolveRequestedCompanyId(req);
    const requestedCompanyId = resolved.companyId;

    if (!requestedCompanyId) {
      return res.status(resolved.status).json({ error: resolved.error });
    }

    const auth = await requirePermission(req, requestedCompanyId, 'can_manage_company_settings');
    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error });
    }

    await ensureCompanySettings(requestedCompanyId);

    const {
      support_email,
      support_phone,
      widget_theme_color,
      widget_position,
      widget_welcome_title,
      widget_welcome_message,
      max_active_chats_per_agent,
      max_pending_escalations_per_agent,
      routing_strategy,
      escalation_rules,
    } = req.body || {};

    const previous = await query('SELECT * FROM company_settings WHERE company_id = $1 LIMIT 1', [requestedCompanyId]);
    const previousRow = previous.rows[0] || null;

    const nextMaxActive = Number(max_active_chats_per_agent ?? previousRow?.max_active_chats_per_agent ?? 5);
    if (!Number.isInteger(nextMaxActive) || nextMaxActive < 1 || nextMaxActive > 100) {
      return res.status(400).json({ error: 'max_active_chats_per_agent must be an integer between 1 and 100' });
    }

    const nextMaxPending = Number(max_pending_escalations_per_agent ?? previousRow?.max_pending_escalations_per_agent ?? 5);
    if (!Number.isInteger(nextMaxPending) || nextMaxPending < 1 || nextMaxPending > 100) {
      return res.status(400).json({ error: 'max_pending_escalations_per_agent must be an integer between 1 and 100' });
    }

    const update = await query(
      `UPDATE company_settings
       SET support_email = $2,
           support_phone = $3,
           widget_theme_color = $4,
           widget_position = $5,
           widget_welcome_title = $6,
           widget_welcome_message = $7,
           max_active_chats_per_agent = $8,
           max_pending_escalations_per_agent = $9,
           routing_strategy = $10,
           escalation_rules = $11,
           updated_at = NOW()
       WHERE company_id = $1
       RETURNING *`,
      [
        requestedCompanyId,
        support_email ?? previousRow?.support_email ?? null,
        support_phone ?? previousRow?.support_phone ?? null,
        widget_theme_color ?? previousRow?.widget_theme_color ?? '#3B82F6',
        widget_position ?? previousRow?.widget_position ?? 'bottom-right',
        widget_welcome_title ?? previousRow?.widget_welcome_title ?? 'AI Support',
        widget_welcome_message ?? previousRow?.widget_welcome_message ?? 'How can we help you today?',
        nextMaxActive,
        nextMaxPending,
        routing_strategy ?? previousRow?.routing_strategy ?? 'round_robin',
        escalation_rules ?? previousRow?.escalation_rules ?? {},
      ]
    );

    await recordAuditLog(
      requestedCompanyId,
      auth.agent.id,
      'settings.updated',
      'company_settings',
      String(requestedCompanyId),
      previousRow,
      update.rows[0],
      req
    );

    res.json({ settings: update.rows[0] });
  } catch (err) {
    console.error('PUT /api/admin/settings error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/agents', async (req, res) => {
  try {
    const resolved = await resolveRequestedCompanyId(req);
    const requestedCompanyId = resolved.companyId;

    if (!requestedCompanyId) {
      return res.status(resolved.status).json({ error: resolved.error });
    }

    const auth = await requirePermission(req, requestedCompanyId, 'can_manage_agents');
    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error });
    }

    const includeInactive = String(req.query.include_inactive || '').toLowerCase() === 'true';
    const roleKey = normalizeRoleKey(auth.agent.role_key || auth.agent.role || '');
    const scope = await resolveHierarchyScope(requestedCompanyId, auth.agent);

    let whereClause = 'a.company_id = $1';
    const params = [requestedCompanyId];

    if (roleKey === 'team_leader' || roleKey === 'agent') {
      const teamIds = scope.teamIds || [];
      if (teamIds.length > 0) {
        whereClause += ' AND (a.team_id = ANY($2::int[]) OR LOWER(COALESCE(a.team_name, \'\')) = LOWER($3))';
        params.push(teamIds, String(auth.agent.team_name || ''));
      } else if (auth.agent.team_name) {
        whereClause += ' AND LOWER(COALESCE(a.team_name, \'\')) = LOWER($2)';
        params.push(String(auth.agent.team_name));
      }
    } else if (roleKey === 'ops') {
      const operationIds = scope.operationIds || [];
      if (operationIds.length > 0) {
        whereClause += ` AND (
          a.ops_id = ANY($2::int[])
          OR a.team_id IN (
            SELECT id FROM company_hierarchy_nodes
            WHERE company_id = $1 AND parent_id = ANY($2::int[]) AND is_active = true
          )
          OR LOWER(COALESCE(a.team_name, \'\')) = LOWER($3)
        )`;
        params.push(operationIds, String(auth.agent.team_name || ''));
      }
    }

    const result = await query(
      `SELECT a.id, a.company_id, a.name, a.email, a.role, a.role_id,
              COALESCE(cr.role_name, a.role) AS role_name,
              COALESCE(cr.role_key, a.role) AS role_key,
              a.team_name, a.team_id, a.ops_id, a.manager_id, a.is_active, a.created_at
       FROM agents a
       LEFT JOIN company_roles cr ON cr.id = a.role_id
       WHERE ${whereClause}
         AND ($${params.length + 1}::boolean = true OR a.is_active = true)
       ORDER BY a.created_at ASC, a.id ASC`,
      [...params, includeInactive]
    );

    res.json({ agents: result.rows, current_agent: auth.agent });
  } catch (err) {
    console.error('GET /api/admin/agents error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/permissions/catalog', async (req, res) => {
  try {
    const resolved = await resolveRequestedCompanyId(req);
    const requestedCompanyId = resolved.companyId;
    if (!requestedCompanyId) {
      return res.status(resolved.status).json({ error: resolved.error });
    }

    const auth = await requirePermission(req, requestedCompanyId, 'can_manage_roles');
    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error });
    }

    res.json({ permissions: PERMISSION_CATALOG });
  } catch (err) {
    console.error('GET /api/admin/permissions/catalog error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/roles', async (req, res) => {
  try {
    const resolved = await resolveRequestedCompanyId(req);
    const requestedCompanyId = resolved.companyId;
    if (!requestedCompanyId) {
      return res.status(resolved.status).json({ error: resolved.error });
    }

    const auth = await requirePermission(req, requestedCompanyId, 'can_manage_roles');
    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error });
    }

    const roles = await getCompanyRoles(requestedCompanyId, {
      includeInactive: String(req.query.include_inactive || '').toLowerCase() === 'true',
    });

    res.json({ roles, current_agent: auth.agent });
  } catch (err) {
    console.error('GET /api/admin/roles error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/roles', async (req, res) => {
  try {
    const resolved = await resolveRequestedCompanyId(req);
    const requestedCompanyId = resolved.companyId;
    if (!requestedCompanyId) {
      return res.status(resolved.status).json({ error: resolved.error });
    }

    const auth = await requirePermission(req, requestedCompanyId, 'can_manage_roles');
    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error });
    }

    const roleName = String(req.body?.role_name || '').trim();
    const roleKey = normalizeRoleKey(req.body?.role_key || roleName);
    const description = String(req.body?.description || '').trim() || null;
    const reportsToRoleId = req.body?.reports_to_role_id ? Number(req.body.reports_to_role_id) : null;
    const permissions = Array.isArray(req.body?.permissions) ? req.body.permissions : [];
    const manageableRoleIds = Array.isArray(req.body?.manageable_role_ids) ? req.body.manageable_role_ids : [];

    if (!roleName) {
      return res.status(400).json({ error: 'role_name is required' });
    }
    if (!roleKey || !/^[a-z][a-z0-9_]{1,63}$/.test(roleKey)) {
      return res.status(400).json({ error: 'role_key must match [a-z][a-z0-9_]{1,63}' });
    }

    const created = await query(
      `INSERT INTO company_roles (company_id, role_key, role_name, description, reports_to_role_id, is_system, is_active, updated_at)
       VALUES ($1, $2, $3, $4, $5, false, true, NOW())
       RETURNING id, company_id, role_key, role_name, description, reports_to_role_id, is_system, is_active, created_at, updated_at`,
      [requestedCompanyId, roleKey, roleName, description, reportsToRoleId]
    );

    const roleId = created.rows[0].id;
    await replaceRolePermissions(roleId, permissions);
    await replaceRoleManageTargets(roleId, manageableRoleIds, requestedCompanyId);

    const [role] = await getCompanyRoles(requestedCompanyId, { includeInactive: true }).then((roles) => roles.filter((r) => r.id === roleId));

    await recordAuditLog(
      requestedCompanyId,
      auth.agent.id,
      'role.created',
      'company_role',
      String(roleId),
      null,
      role,
      req
    );

    res.status(201).json({ role });
  } catch (err) {
    console.error('POST /api/admin/roles error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/admin/roles/:roleId', async (req, res) => {
  try {
    const resolved = await resolveRequestedCompanyId(req);
    const requestedCompanyId = resolved.companyId;
    const roleId = Number(req.params.roleId);
    if (!requestedCompanyId) {
      return res.status(resolved.status).json({ error: resolved.error });
    }
    if (!Number.isInteger(roleId) || roleId <= 0) {
      return res.status(400).json({ error: 'invalid roleId' });
    }

    const auth = await requirePermission(req, requestedCompanyId, 'can_manage_roles');
    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error });
    }

    const previous = await query(
      `SELECT id, company_id, role_key, role_name, description, reports_to_role_id, is_system, is_active
       FROM company_roles WHERE id = $1 AND company_id = $2 LIMIT 1`,
      [roleId, requestedCompanyId]
    );
    if (!previous.rows.length) {
      return res.status(404).json({ error: 'role not found' });
    }

    const prev = previous.rows[0];
    const roleName = req.body?.role_name !== undefined ? String(req.body.role_name || '').trim() : prev.role_name;
    const roleKey = req.body?.role_key !== undefined ? normalizeRoleKey(req.body.role_key) : prev.role_key;
    const description = req.body?.description !== undefined ? (String(req.body.description || '').trim() || null) : prev.description;
    const reportsToRoleId = req.body?.reports_to_role_id !== undefined
      ? (req.body.reports_to_role_id ? Number(req.body.reports_to_role_id) : null)
      : prev.reports_to_role_id;
    const isActive = req.body?.is_active !== undefined ? !!req.body.is_active : prev.is_active;

    if (!roleName) {
      return res.status(400).json({ error: 'role_name cannot be empty' });
    }
    if (!roleKey || !/^[a-z][a-z0-9_]{1,63}$/.test(roleKey)) {
      return res.status(400).json({ error: 'role_key must match [a-z][a-z0-9_]{1,63}' });
    }

    const updated = await query(
      `UPDATE company_roles
       SET role_key = $3,
           role_name = $4,
           description = $5,
           reports_to_role_id = $6,
           is_active = $7,
           updated_at = NOW()
       WHERE id = $1 AND company_id = $2
       RETURNING id`,
      [roleId, requestedCompanyId, roleKey, roleName, description, reportsToRoleId, isActive]
    );

    if (Array.isArray(req.body?.permissions)) {
      await replaceRolePermissions(roleId, req.body.permissions);
    }
    if (Array.isArray(req.body?.manageable_role_ids)) {
      await replaceRoleManageTargets(roleId, req.body.manageable_role_ids, requestedCompanyId);
    }

    const [role] = await getCompanyRoles(requestedCompanyId, { includeInactive: true }).then((roles) => roles.filter((r) => r.id === updated.rows[0].id));

    await recordAuditLog(
      requestedCompanyId,
      auth.agent.id,
      'role.updated',
      'company_role',
      String(roleId),
      prev,
      role,
      req
    );

    res.json({ role });
  } catch (err) {
    console.error('PUT /api/admin/roles/:roleId error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/admin/roles/:roleId', async (req, res) => {
  try {
    const resolved = await resolveRequestedCompanyId(req);
    const requestedCompanyId = resolved.companyId;
    const roleId = Number(req.params.roleId);
    if (!requestedCompanyId) {
      return res.status(resolved.status).json({ error: resolved.error });
    }
    if (!Number.isInteger(roleId) || roleId <= 0) {
      return res.status(400).json({ error: 'invalid roleId' });
    }

    const auth = await requirePermission(req, requestedCompanyId, 'can_manage_roles');
    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error });
    }

    const previous = await query(
      `SELECT id, company_id, role_key, role_name, description, reports_to_role_id, is_system, is_active
       FROM company_roles WHERE id = $1 AND company_id = $2 LIMIT 1`,
      [roleId, requestedCompanyId]
    );
    if (!previous.rows.length) {
      return res.status(404).json({ error: 'role not found' });
    }
    const activeUse = await query(
      `SELECT COUNT(*)::int AS count FROM agents WHERE company_id = $1 AND role_id = $2 AND is_active = true`,
      [requestedCompanyId, roleId]
    );
    if ((activeUse.rows[0]?.count || 0) > 0) {
      return res.status(400).json({ error: 'role is assigned to active agents' });
    }

    await query(
      `UPDATE company_roles SET is_active = false, updated_at = NOW() WHERE id = $1 AND company_id = $2`,
      [roleId, requestedCompanyId]
    );
    await query(
      `UPDATE company_roles SET reports_to_role_id = NULL, updated_at = NOW()
       WHERE company_id = $1 AND reports_to_role_id = $2`,
      [requestedCompanyId, roleId]
    );
    await query(`DELETE FROM role_permissions WHERE role_id = $1`, [roleId]);
    await query(`DELETE FROM role_management_relationships WHERE role_id = $1 OR manageable_role_id = $1`, [roleId]);

    await recordAuditLog(
      requestedCompanyId,
      auth.agent.id,
      'role.deleted',
      'company_role',
      String(roleId),
      previous.rows[0],
      { ...previous.rows[0], is_active: false },
      req
    );

    res.json({ ok: true });
  } catch (err) {
    console.error('DELETE /api/admin/roles/:roleId error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/roles-model', async (req, res) => {
  try {
    const resolved = await resolveRequestedCompanyId(req);
    const requestedCompanyId = resolved.companyId;

    if (!requestedCompanyId) {
      return res.status(resolved.status).json({ error: resolved.error });
    }

    const auth = await requirePermission(req, requestedCompanyId, 'can_manage_roles');
    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error });
    }

    const roles = await getCompanyRoles(requestedCompanyId, {
      includeInactive: String(req.query.include_inactive || '').toLowerCase() === 'true',
    });

    res.json({
      roles,
      current_agent: auth.agent,
    });
  } catch (err) {
    console.error('GET /api/admin/roles-model error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/roles-model', async (req, res) => {
  try {
    const resolved = await resolveRequestedCompanyId(req);
    const requestedCompanyId = resolved.companyId;

    if (!requestedCompanyId) {
      return res.status(resolved.status).json({ error: resolved.error });
    }

    const auth = await requirePermission(req, requestedCompanyId, 'can_manage_roles');
    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error });
    }

    const roleName = String(req.body?.display_name || req.body?.role_name || '').trim();
    const roleKey = normalizeRoleKey(req.body?.role_key || roleName);
    const description = String(req.body?.description || '').trim() || null;
    const permissions = Array.isArray(req.body?.permissions)
      ? req.body.permissions
      : (req.body?.permissions && typeof req.body.permissions === 'object'
        ? Object.keys(req.body.permissions).filter((k) => !!req.body.permissions[k])
        : []);

    if (!roleName) {
      return res.status(400).json({ error: 'role_name is required' });
    }
    if (!roleKey || !/^[a-z][a-z0-9_]{1,63}$/.test(roleKey)) {
      return res.status(400).json({ error: 'role_key must match [a-z][a-z0-9_]{1,63}' });
    }

    const created = await query(
      `INSERT INTO company_roles (company_id, role_key, role_name, description, is_system, is_active, updated_at)
       VALUES ($1, $2, $3, $4, false, true, NOW())
       ON CONFLICT (company_id, role_key) DO UPDATE
       SET role_name = EXCLUDED.role_name,
           description = EXCLUDED.description,
           is_active = true,
           updated_at = NOW()
       RETURNING id`,
      [requestedCompanyId, roleKey, roleName, description]
    );

    const roleId = created.rows[0].id;
    await replaceRolePermissions(roleId, permissions);

    if (Array.isArray(req.body?.manageable_role_ids)) {
      await replaceRoleManageTargets(roleId, req.body.manageable_role_ids, requestedCompanyId);
    }

    const role = (await getCompanyRoles(requestedCompanyId, { includeInactive: true })).find((r) => r.id === roleId);

    await recordAuditLog(
      requestedCompanyId,
      auth.agent.id,
      'role_model.upserted',
      'role_definition',
      roleKey,
      null,
      role,
      req
    );

    res.status(201).json({ role });
  } catch (err) {
    console.error('POST /api/admin/roles-model error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/admin/roles-model/:roleKey', async (req, res) => {
  try {
    const resolved = await resolveRequestedCompanyId(req);
    const requestedCompanyId = resolved.companyId;
    const roleKey = normalizeRoleKey(req.params.roleKey);

    if (!requestedCompanyId) {
      return res.status(resolved.status).json({ error: resolved.error });
    }

    const auth = await requirePermission(req, requestedCompanyId, 'can_manage_roles');
    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error });
    }

    const previous = await query(
      `SELECT id, company_id, role_key, role_name, description, is_system, is_active
       FROM company_roles WHERE company_id = $1 AND role_key = $2 LIMIT 1`,
      [requestedCompanyId, roleKey]
    );
    if (previous.rows.length === 0) {
      return res.status(404).json({ error: 'role definition not found' });
    }

    const roleName = req.body?.display_name !== undefined
      ? String(req.body.display_name || '').trim() || previous.rows[0].role_name
      : previous.rows[0].role_name;
    const description = req.body?.description !== undefined
      ? (String(req.body.description || '').trim() || null)
      : previous.rows[0].description;
    const isActive = req.body?.is_active !== undefined ? !!req.body.is_active : previous.rows[0].is_active;

    await query(
      `UPDATE company_roles
       SET role_name = $3,
           description = $4,
           is_active = $5,
           updated_at = NOW()
       WHERE company_id = $1 AND role_key = $2`,
      [requestedCompanyId, roleKey, roleName, description, isActive]
    );

    if (Array.isArray(req.body?.permissions)) {
      await replaceRolePermissions(previous.rows[0].id, req.body.permissions);
    }
    if (Array.isArray(req.body?.manageable_role_ids)) {
      await replaceRoleManageTargets(previous.rows[0].id, req.body.manageable_role_ids, requestedCompanyId);
    }

    const role = (await getCompanyRoles(requestedCompanyId, { includeInactive: true })).find((r) => r.id === previous.rows[0].id);

    await recordAuditLog(
      requestedCompanyId,
      auth.agent.id,
      'role_model.updated',
      'role_definition',
      roleKey,
      previous.rows[0],
      role,
      req
    );

    res.json({ role });
  } catch (err) {
    console.error('PUT /api/admin/roles-model/:roleKey error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/admin/roles-model/:roleKey', async (req, res) => {
  try {
    const resolved = await resolveRequestedCompanyId(req);
    const requestedCompanyId = resolved.companyId;
    const roleKey = normalizeRoleKey(req.params.roleKey);

    if (!requestedCompanyId) {
      return res.status(resolved.status).json({ error: resolved.error });
    }

    const auth = await requirePermission(req, requestedCompanyId, 'can_manage_roles');
    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error });
    }

    const previous = await query(
      `SELECT id, company_id, role_key, role_name, is_system, is_active
       FROM company_roles WHERE company_id = $1 AND role_key = $2 LIMIT 1`,
      [requestedCompanyId, roleKey]
    );
    if (previous.rows.length === 0) {
      return res.status(404).json({ error: 'role definition not found' });
    }

    const inUse = await query(
      `SELECT COUNT(*)::int AS count FROM agents WHERE company_id = $1 AND role_id = $2 AND is_active = true`,
      [requestedCompanyId, previous.rows[0].id]
    );
    if ((inUse.rows[0]?.count || 0) > 0) {
      return res.status(400).json({ error: 'role is assigned to active users' });
    }

    await query(
      `UPDATE company_roles
       SET is_active = false, updated_at = NOW()
       WHERE company_id = $1 AND role_key = $2`,
      [requestedCompanyId, roleKey]
    );
    await query(
      `UPDATE company_roles SET reports_to_role_id = NULL, updated_at = NOW()
       WHERE company_id = $1 AND reports_to_role_id = $2`,
      [requestedCompanyId, previous.rows[0].id]
    );
    await query(`DELETE FROM role_permissions WHERE role_id = $1`, [previous.rows[0].id]);
    await query(`DELETE FROM role_management_relationships WHERE role_id = $1 OR manageable_role_id = $1`, [previous.rows[0].id]);

    await recordAuditLog(
      requestedCompanyId,
      auth.agent.id,
      'role_model.deactivated',
      'role_definition',
      roleKey,
      previous.rows[0],
      { ...previous.rows[0], is_active: false },
      req
    );

    res.json({ role: { ...previous.rows[0], is_active: false }, ok: true });
  } catch (err) {
    console.error('DELETE /api/admin/roles-model/:roleKey error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/admin/agents/:agentId/role', async (req, res) => {
  try {
    const { agentId } = req.params;
    const resolved = await resolveRequestedCompanyId(req);
    const requestedCompanyId = resolved.companyId;

    if (!requestedCompanyId) {
      return res.status(resolved.status).json({ error: resolved.error });
    }

    const auth = await requirePermission(req, requestedCompanyId, 'can_manage_agents');
    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error });
    }

    const requestedRoleId = req.body?.role_id ? Number(req.body.role_id) : null;
    const requestedRoleKey = normalizeRoleKey(req.body?.role);
    const roleDefinitions = await getCompanyRoleDefinitions(requestedCompanyId);
    const targetRole = requestedRoleId
      ? roleDefinitions.find((r) => Number(r.id) === requestedRoleId && r.is_active)
      : roleDefinitions.find((r) => r.role_key === requestedRoleKey && r.is_active);
    if (!targetRole) {
      return res.status(400).json({ error: 'invalid role for this company' });
    }

    const previous = await query(
      'SELECT id, company_id, name, email, role, role_id, team_name, team_id, ops_id, manager_id, is_active FROM agents WHERE id = $1 AND company_id = $2 LIMIT 1',
      [agentId, requestedCompanyId]
    );

    if (previous.rows.length === 0) {
      return res.status(404).json({ error: 'agent not found' });
    }

    const previousRoleId = previous.rows[0].role_id || null;
    if (!canRoleManageTarget(auth.agent.role_id, previousRoleId, roleDefinitions) || !canRoleManageTarget(auth.agent.role_id, targetRole.id, roleDefinitions)) {
      return res.status(403).json({ error: 'insufficient permissions for target role' });
    }

    const update = await query(
      `UPDATE agents
       SET role = $3,
           role_id = $4
       WHERE id = $1 AND company_id = $2
       RETURNING id, company_id, name, email, role, role_id, team_name, team_id, ops_id, manager_id, is_active`,
      [agentId, requestedCompanyId, targetRole.role_key, targetRole.id]
    );

    await recordAuditLog(
      requestedCompanyId,
      auth.agent.id,
      'agent.role.updated',
      'agent',
      String(agentId),
      previous.rows[0],
      update.rows[0],
      req
    );

    res.json({ agent: update.rows[0] });
  } catch (err) {
    console.error('PUT /api/admin/agents/:agentId/role error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/agents', async (req, res) => {
  try {
    const resolved = await resolveRequestedCompanyId(req);
    const requestedCompanyId = resolved.companyId;

    if (!requestedCompanyId) {
      return res.status(resolved.status).json({ error: resolved.error });
    }

    const auth = await requirePermission(req, requestedCompanyId, 'can_manage_agents');
    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error });
    }

    const {
      name,
      email,
      role,
      role_id,
      team_name,
      team_id,
      ops_id,
      manager_id,
    } = req.body || {};

    let nextTeamId = team_id !== undefined && team_id !== null && team_id !== '' ? Number(team_id) : null;
    let nextOpsId = ops_id !== undefined && ops_id !== null && ops_id !== '' ? Number(ops_id) : null;

    if (nextTeamId !== null) {
      const teamCheck = await query(
        `SELECT id, parent_id, name FROM company_hierarchy_nodes WHERE id = $1 AND company_id = $2 AND is_active = true LIMIT 1`,
        [nextTeamId, requestedCompanyId]
      );
      if (!teamCheck.rows.length) {
        return res.status(400).json({ error: 'team not found for this company' });
      }
      const teamNode = teamCheck.rows[0];
      if (nextOpsId !== null && Number(teamNode.parent_id) !== Number(nextOpsId)) {
        return res.status(400).json({ error: 'selected team does not belong to the chosen operation' });
      }
      nextOpsId = teamNode.parent_id ? Number(teamNode.parent_id) : nextOpsId;
      if (!team_name || String(team_name).trim() !== teamNode.name) {
        req.body = { ...req.body, team_name: teamNode.name, team_id: nextTeamId, ops_id: nextOpsId };
      }
    }

    const trimmedName = String(name || '').trim();
    if (!trimmedName) {
      return res.status(400).json({ error: 'name is required' });
    }

    const normalized = normalizeRoleKey(role);
    const roleDefinitions = await getCompanyRoleDefinitions(requestedCompanyId);
    const targetRole = role_id
      ? roleDefinitions.find((r) => Number(r.id) === Number(role_id) && r.is_active)
      : roleDefinitions.find((r) => r.role_key === normalized && r.is_active);
    if (!targetRole) {
      return res.status(400).json({ error: 'invalid role for this company' });
    }
    if (!canRoleManageTarget(auth.agent.role_id, targetRole.id, roleDefinitions)) {
      return res.status(403).json({ error: 'insufficient permissions for target role' });
    }

    const create = await query(
      `INSERT INTO agents (company_id, name, email, role, role_id, team_name, team_id, ops_id, manager_id, password_hash, is_active, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'admin-created', true, NOW())
       RETURNING id, company_id, name, email, role, role_id, team_name, team_id, ops_id, manager_id, is_active, created_at`,
      [
        requestedCompanyId,
        trimmedName,
        (email || '').trim() || null,
        targetRole.role_key,
        targetRole.id,
        (req.body?.team_name || team_name || '').trim() || null,
        nextTeamId,
        nextOpsId,
        manager_id ? Number(manager_id) : null,
      ]
    );

    await recordAuditLog(
      requestedCompanyId,
      auth.agent.id,
      'agent.created',
      'agent',
      String(create.rows[0].id),
      null,
      create.rows[0],
      req
    );

    res.status(201).json({ agent: create.rows[0] });
  } catch (err) {
    console.error('POST /api/admin/agents error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/admin/agents/:agentId', async (req, res) => {
  try {
    const { agentId } = req.params;
    const resolved = await resolveRequestedCompanyId(req);
    const requestedCompanyId = resolved.companyId;

    if (!requestedCompanyId) {
      return res.status(resolved.status).json({ error: resolved.error });
    }

    const auth = await requirePermission(req, requestedCompanyId, 'can_manage_agents');
    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error });
    }

    const previous = await query(
      `SELECT id, company_id, name, email, role, role_id, team_name, team_id, ops_id, manager_id, is_active
       FROM agents WHERE id = $1 AND company_id = $2 LIMIT 1`,
      [agentId, requestedCompanyId]
    );

    if (previous.rows.length === 0) {
      return res.status(404).json({ error: 'agent not found' });
    }

    const prev = previous.rows[0];
    const requestedRoleId = req.body?.role_id !== undefined ? Number(req.body.role_id) : prev.role_id;
    const requestedRoleKey = req.body?.role !== undefined ? normalizeRoleKey(req.body.role) : prev.role;
    const roleDefinitions = await getCompanyRoleDefinitions(requestedCompanyId);
    const targetRole = requestedRoleId
      ? roleDefinitions.find((r) => Number(r.id) === Number(requestedRoleId) && r.is_active)
      : roleDefinitions.find((r) => r.role_key === requestedRoleKey && r.is_active);
    if (!targetRole) {
      return res.status(400).json({ error: 'invalid role for this company' });
    }
    if (!canRoleManageTarget(auth.agent.role_id, prev.role_id, roleDefinitions) || !canRoleManageTarget(auth.agent.role_id, targetRole.id, roleDefinitions)) {
      return res.status(403).json({ error: 'insufficient permissions for target role' });
    }

    const nextName = (req.body && req.body.name !== undefined) ? String(req.body.name || '').trim() : prev.name;
    const nextEmail = (req.body && req.body.email !== undefined) ? (String(req.body.email || '').trim() || null) : prev.email;
    const nextTeam = (req.body && req.body.team_name !== undefined) ? (String(req.body.team_name || '').trim() || null) : prev.team_name;
    const nextTeamId = (req.body && req.body.team_id !== undefined) ? (req.body.team_id ? Number(req.body.team_id) : null) : prev.team_id;
    if (nextTeamId !== null) {
      const teamCheck = await query(
        `SELECT id, parent_id, name FROM company_hierarchy_nodes WHERE id = $1 AND company_id = $2 AND is_active = true LIMIT 1`,
        [nextTeamId, requestedCompanyId]
      );
      if (!teamCheck.rows.length) {
        return res.status(400).json({ error: 'team not found for this company' });
      }
      const teamNode = teamCheck.rows[0];
      const requestedOpsId = (req.body && req.body.ops_id !== undefined) ? (req.body.ops_id ? Number(req.body.ops_id) : null) : prev.ops_id;
      if (requestedOpsId !== null && Number(teamNode.parent_id) !== Number(requestedOpsId)) {
        return res.status(400).json({ error: 'selected team does not belong to the chosen operation' });
      }
    }
    const nextOpsId = (req.body && req.body.ops_id !== undefined) ? (req.body.ops_id ? Number(req.body.ops_id) : null) : prev.ops_id;
    const nextManagerId = (req.body && req.body.manager_id !== undefined) ? (req.body.manager_id ? Number(req.body.manager_id) : null) : prev.manager_id;
    const nextIsActive = (req.body && req.body.is_active !== undefined) ? !!req.body.is_active : prev.is_active;

    if (!nextName) {
      return res.status(400).json({ error: 'name cannot be empty' });
    }

    const update = await query(
      `UPDATE agents
       SET name = $3,
           email = $4,
           role = $5,
           role_id = $6,
           team_name = $7,
           team_id = $8,
           ops_id = $9,
           manager_id = $10,
           is_active = $11
       WHERE id = $1 AND company_id = $2
       RETURNING id, company_id, name, email, role, role_id, team_name, team_id, ops_id, manager_id, is_active, created_at`,
      [agentId, requestedCompanyId, nextName, nextEmail, targetRole.role_key, targetRole.id, nextTeam, nextTeamId, nextOpsId, nextManagerId, nextIsActive]
    );

    await recordAuditLog(
      requestedCompanyId,
      auth.agent.id,
      'agent.updated',
      'agent',
      String(agentId),
      prev,
      update.rows[0],
      req
    );

    res.json({ agent: update.rows[0] });
  } catch (err) {
    console.error('PUT /api/admin/agents/:agentId error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/admin/agents/:agentId', async (req, res) => {
  try {
    const { agentId } = req.params;
    const resolved = await resolveRequestedCompanyId(req);
    const requestedCompanyId = resolved.companyId;

    if (!requestedCompanyId) {
      return res.status(resolved.status).json({ error: resolved.error });
    }

    const auth = await requirePermission(req, requestedCompanyId, 'can_manage_agents');
    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error });
    }

    const previous = await query(
      `SELECT id, company_id, name, email, role, role_id, team_name, team_id, ops_id, manager_id, is_active
       FROM agents WHERE id = $1 AND company_id = $2 LIMIT 1`,
      [agentId, requestedCompanyId]
    );

    if (previous.rows.length === 0) {
      return res.status(404).json({ error: 'agent not found' });
    }

    const roleDefinitions = await getCompanyRoleDefinitions(requestedCompanyId);
    if (!canRoleManageTarget(auth.agent.role_id, previous.rows[0].role_id, roleDefinitions)) {
      return res.status(403).json({ error: 'insufficient permissions for target role' });
    }

    const update = await query(
      `UPDATE agents SET is_active = false WHERE id = $1 AND company_id = $2
       RETURNING id, company_id, name, email, role, role_id, team_name, team_id, ops_id, manager_id, is_active`,
      [agentId, requestedCompanyId]
    );

    await recordAuditLog(
      requestedCompanyId,
      auth.agent.id,
      'agent.deactivated',
      'agent',
      String(agentId),
      previous.rows[0],
      update.rows[0],
      req
    );

    res.json({ ok: true, agent: update.rows[0] });
  } catch (err) {
    console.error('DELETE /api/admin/agents/:agentId error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/audit-log', async (req, res) => {
  try {
    const resolved = await resolveRequestedCompanyId(req);
    const requestedCompanyId = resolved.companyId;

    if (!requestedCompanyId) {
      return res.status(resolved.status).json({ error: resolved.error });
    }

    const auth = await requirePermission(req, requestedCompanyId, 'can_view_analytics');
    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error });
    }

    const limit = Math.min(200, Math.max(1, Number(req.query.limit || 100)));
    const result = await query(
      `SELECT al.id, al.company_id, al.actor_agent_id, a.name AS actor_name,
              al.action, al.resource_type, al.resource_id,
              al.old_value, al.new_value, al.ip_address, al.created_at
       FROM audit_log al
       LEFT JOIN agents a ON a.id = al.actor_agent_id
       WHERE al.company_id = $1
       ORDER BY al.created_at DESC
       LIMIT $2`,
      [requestedCompanyId, limit]
    );

    res.json({ logs: result.rows });
  } catch (err) {
    console.error('GET /api/admin/audit-log error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/reviews', async (req, res) => {
  try {
    const resolved = await resolveRequestedCompanyId(req);
    const requestedCompanyId = resolved.companyId;

    if (!requestedCompanyId) {
      return res.status(resolved.status).json({ error: resolved.error });
    }

    const auth = await requireAnyPermission(req, requestedCompanyId, ['can_view_analytics', 'can_view_all_conversations', 'can_view_team_conversations']);
    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error });
    }

    const roleKey = normalizeRoleKey(auth.agent.role_key || auth.agent.role || '');
    let scope = String(req.query.scope || 'company').toLowerCase();
    const targetAgentName = String(req.query.agent_name || '').trim();
    const targetTeamName = String(req.query.team_name || '').trim();
    const targetOperationName = String(req.query.operation_name || '').trim();

    if (roleKey === 'team_leader' && ['company', 'operation', 'ops'].includes(scope)) {
      scope = 'team';
    }
    if (roleKey === 'ops' && scope === 'company') {
      scope = 'operation';
    }

    let whereClause = 'cr.company_id = $1';
    const params = [requestedCompanyId];

    if (scope === 'agent' && targetAgentName) {
      whereClause += ' AND LOWER(ag.name) = LOWER($2)';
      params.push(targetAgentName);
    } else if (scope === 'team') {
      const team = targetTeamName || auth.agent.team_name || '';
      if (team) {
        whereClause += ` AND (
          LOWER(COALESCE(ag.team_name, '')) = LOWER($2)
          OR LOWER(COALESCE(ag.team_name, '')) = LOWER($3)
        )`;
        params.push(team, team);
      }
    } else if (scope === 'ops' || scope === 'operation') {
      const team = targetTeamName || auth.agent.team_name || '';
      const operation = targetOperationName || auth.agent.team_name || '';
      if (team) {
        whereClause += ` AND (
          LOWER(COALESCE(ag.team_name, '')) = LOWER($2)
          OR LOWER(COALESCE(h.name, '')) = LOWER($2)
          OR LOWER(COALESCE(h.name, '')) = LOWER($3)
        )`;
        params.push(team, operation);
      } else if (operation) {
        whereClause += ` AND LOWER(COALESCE(h.name, '')) = LOWER($2)`;
        params.push(operation);
      } else if (auth.agent.team_id) {
        const operationMatch = await query(
          `SELECT parent_id FROM company_hierarchy_nodes WHERE id = $1 AND company_id = $2 AND is_active = true LIMIT 1`,
          [auth.agent.team_id, requestedCompanyId]
        );
        const opId = operationMatch.rows[0]?.parent_id;
        if (opId) {
          whereClause += ` AND (
            a.team_id IN (
              SELECT id FROM company_hierarchy_nodes WHERE company_id = $1 AND parent_id = $2 AND is_active = true
            )
            OR a.team_id = $3
          )`;
          params.push(opId, auth.agent.team_id);
        }
      }
    } else if (scope === 'team_leader') {
      if (!agentHasPermission(auth.agent, 'can_view_all_conversations') && auth.agent.team_name) {
        whereClause += ` AND LOWER(COALESCE(ag.team_name, '')) = LOWER($2)`;
        params.push(auth.agent.team_name);
      }
    }

    const avgRes = await query(
      `SELECT
         ROUND(
           AVG((COALESCE(cr.satisfaction_score, 0) + COALESCE(cr.attribute_help_score, 0) +
                COALESCE(cr.attribute_understood_score, 0) + COALESCE(cr.attribute_next_step_score, 0)) / 4.0)::numeric, 2
         ) AS overall_satisfaction,
         ROUND(AVG(cr.recommend_score)::numeric, 2) AS recommend,
         ROUND(AVG(cr.satisfaction_score)::numeric, 2) AS satisfaction,
         ROUND(AVG(cr.attribute_help_score)::numeric, 2) AS attribute_help,
         ROUND(AVG(cr.attribute_understood_score)::numeric, 2) AS attribute_understood,
         ROUND(AVG(cr.attribute_next_step_score)::numeric, 2) AS attribute_next_step,
         COUNT(*)::int AS total_reviews
       FROM chat_reviews cr
       LEFT JOIN agents ag ON ag.id = cr.assigned_agent_id
       LEFT JOIN company_hierarchy_nodes h ON h.company_id = cr.company_id AND h.name = ag.team_name
       WHERE ${whereClause}`,
      params
    );

    const reviewsRes = await query(
      `SELECT
         cr.id,
         cs.session_key,
         cr.satisfaction_score,
         cr.attribute_help_score,
         cr.attribute_understood_score,
         cr.attribute_next_step_score,
         cr.recommend_score,
         ROUND(
           ((COALESCE(cr.satisfaction_score, 0) + COALESCE(cr.attribute_help_score, 0) +
             COALESCE(cr.attribute_understood_score, 0) + COALESCE(cr.attribute_next_step_score, 0)) / 4.0)::numeric, 2
         ) AS overall_satisfaction,
         cr.written_feedback,
         cr.created_at,
         ag.name AS assigned_agent_name,
         ag.role AS assigned_agent_role,
         ag.team_name AS assigned_agent_team
       FROM chat_reviews cr
       JOIN chat_sessions cs ON cs.id = cr.session_id
       LEFT JOIN agents ag ON ag.id = cr.assigned_agent_id
       LEFT JOIN company_hierarchy_nodes h ON h.company_id = cr.company_id AND h.name = ag.team_name
       WHERE ${whereClause}
       ORDER BY cr.created_at DESC
       LIMIT 200`,
      params
    );

    res.json({
      scope,
      averages: avgRes.rows[0] || {
        overall_satisfaction: null,
        recommend: null,
        satisfaction: null,
        attribute_help: null,
        attribute_understood: null,
        attribute_next_step: null,
        total_reviews: 0,
      },
      reviews: reviewsRes.rows,
    });
  } catch (err) {
    console.error('GET /api/admin/reviews error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Step 4: Chat session APIs
app.post('/api/sessions', async (req, res) => {
  try {
    const resolved = await resolveRequestedCompanyId(req);
    if (!resolved.companyId) {
      return res.status(resolved.status).json({ error: resolved.error });
    }

    const companyId = resolved.companyId;
    const session_key = `sess_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    const result = await query(
      'INSERT INTO chat_sessions (company_id, session_key, status, created_at, updated_at) VALUES ($1, $2, $3, NOW(), NOW()) RETURNING id, session_key, status',
      [companyId, session_key, 'open']
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('POST /api/sessions error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/sessions/:sessionKey/messages', async (req, res) => {
  try {
    const { sessionKey } = req.params;
    const { sender, role, content } = req.body;
    const resolved = await resolveRequestedCompanyId(req);
    const requestedCompanyId = resolved.companyId;
    
    console.log(`[POST /api/sessions/:sessionKey/messages] Received sessionKey: "${sessionKey}", company_id: ${requestedCompanyId}, sender: ${sender}, role: ${role}`);

    if (!requestedCompanyId) {
      return res.status(resolved.status).json({ error: resolved.error });
    }
    
    if (!sender || !role || !content) {
      return res.status(400).json({ error: 'sender, role, content required' });
    }
    
    // Validate tenant access (without leaking session existence)
    const tenantCheck = await validateTenantAccess(sessionKey, requestedCompanyId);
    if (!tenantCheck.authorized) {
      if (tenantCheck.reason === 'company_id_missing') {
        return res.status(400).json({ error: 'company_id required (in body or X-Company-Id header)' });
      }
      console.log(`[TENANT ISOLATION] Access denied: ${tenantCheck.reason}`);
      return res.status(403).json({ error: 'access denied' });
    }
    
    // Resolve session_id from session_key
    console.log(`[POST] Resolving session_id for session_key: "${sessionKey}"`);
    const sessionRes = await query(
      'SELECT id, status FROM chat_sessions WHERE session_key = $1',
      [sessionKey]
    );
    const session_id = sessionRes.rows[0].id;
    const sessionDbStatus = sessionRes.rows[0].status;
    console.log(`[POST] Resolved session_id: ${session_id}, status: ${sessionDbStatus}`);

    if (sessionDbStatus === 'resolved') {
      return res.status(409).json({ error: 'session is resolved — messaging disabled' });
    }
    
    const result = await query(
      'INSERT INTO messages (session_id, sender, role, content) VALUES ($1, $2, $3, $4) RETURNING *',
      [session_id, sender, role, content]
    );
    
    const storedMessage = result.rows[0];
    console.log(`[POST MESSAGE] Stored message_id: ${storedMessage.id}, role: ${role}, sessionKey: ${sessionKey}`);
    let broadcastFired = false;
    const isInternalMessage = /^\[ESCALATION\]|^\[HANDOFF\]/.test(storedMessage.content || '');
    
    // B) Standardized broadcast: type="message_created" for ALL messages
    if (rooms[sessionKey]) {
      const broadcastPayload = {
        type: 'message_created',
        sessionKey: sessionKey,
        companyId: requestedCompanyId,
        message: {
          id: storedMessage.id,
          role: storedMessage.role,
          sender: storedMessage.sender,
          content: storedMessage.content,
          createdAt: storedMessage.created_at,
          internal: isInternalMessage
        }
      };
      
      // Broadcast to widget clients
      if (rooms[sessionKey].widget) {
        console.log(`[BROADCAST] Sending message_created (${sender}) to ${rooms[sessionKey].widget.length} widget client(s), room: ${sessionKey}`);
        rooms[sessionKey].widget.forEach(ws => {
          if (ws.readyState === ws.OPEN) {
            broadcastFired = true;
            ws.send(JSON.stringify(broadcastPayload));
          }
        });
      }
      
      // Broadcast to agent clients
      if (rooms[sessionKey].agent) {
        console.log(`[BROADCAST] Sending message_created (${sender}) to ${rooms[sessionKey].agent.length} agent client(s), room: ${sessionKey}`);
        rooms[sessionKey].agent.forEach(ws => {
          if (ws.readyState === ws.OPEN) {
            broadcastFired = true;
            ws.send(JSON.stringify(broadcastPayload));
          }
        });
      }
    } else {
      console.log(`[BROADCAST] No room found for sessionKey: ${sessionKey} - message NOT broadcast`);
    }

    console.log(`[PIPELINE] companyId=${requestedCompanyId}, sessionKey=${sessionKey}, messageId=${storedMessage.id}, role=${role}, broadcastFired=${broadcastFired}`);
    
    res.json(storedMessage);
  } catch (err) {
    console.error('POST /api/sessions/:sessionKey/messages error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/sessions/:sessionKey/end - End conversation (customer-facing)
app.post('/api/sessions/:sessionKey/end', async (req, res) => {
  try {
    const { sessionKey } = req.params;
    const resolved = await resolveRequestedCompanyId(req);
    const requestedCompanyId = resolved.companyId;
    
    console.log(`[POST /api/sessions/:sessionKey/end] Received sessionKey: "${sessionKey}", company_id: ${requestedCompanyId}`);

    if (!requestedCompanyId) {
      return res.status(resolved.status).json({ error: resolved.error });
    }
    
    // Validate tenant access
    const tenantCheck = await validateTenantAccess(sessionKey, requestedCompanyId);
    if (!tenantCheck.authorized) {
      if (tenantCheck.reason === 'company_id_missing') {
        return res.status(400).json({ error: 'company_id required (in body or X-Company-Id header)' });
      }
      console.log(`[TENANT ISOLATION] Access denied: ${tenantCheck.reason}`);
      return res.status(403).json({ error: 'access denied' });
    }
    
    // Resolve session_id for closing message
    const sessionRes = await query(
      'SELECT id, status FROM chat_sessions WHERE session_key = $1',
      [sessionKey]
    );
    
    if (sessionRes.rows.length === 0) {
      return res.status(404).json({ error: 'session not found' });
    }
    
    const session_id = sessionRes.rows[0].id;
    const currentStatus = sessionRes.rows[0].status;

    if (currentStatus === 'resolved') {
      return res.json({ ok: true, status: 'resolved', alreadyResolved: true });
    }
    
    // FIX BUG 4: Add a closing message visible to customer
    const closingMessage = 'Thanks for chatting with us! Your conversation has been ended.';
    await query(
      'INSERT INTO messages (session_id, sender, role, content) VALUES ($1, $2, $3, $4)',
      [session_id, 'system', 'system', closingMessage]
    );
    console.log(`[END] Closing message inserted for session ${sessionKey}`);
    
    // Update session status to resolved
    const updateRes = await query(
      'UPDATE chat_sessions SET status = $1, updated_at = NOW() WHERE session_key = $2 RETURNING id, status, updated_at',
      ['resolved', sessionKey]
    );
    
    if (updateRes.rows.length === 0) {
      return res.status(404).json({ error: 'session not found' });
    }
    
    console.log(`[END] Session ${sessionKey} status updated to "resolved"`);
    
    // Broadcast session_resolved event to WebSocket clients
    if (rooms[sessionKey]) {
      const resolvedEvent = {
        type: 'session_resolved',
        sessionKey: sessionKey,
        eventId: `resolved:${sessionKey}:${updateRes.rows[0].updated_at?.toISOString?.() || Date.now()}`,
        eventTs: updateRes.rows[0].updated_at
      };
      // Send to all clients
      [...(rooms[sessionKey].widget || []), ...(rooms[sessionKey].agent || [])].forEach(ws => {
        if (ws.readyState === ws.OPEN) {
          ws.send(JSON.stringify(resolvedEvent));
        }
      });
    }
    
    res.json({ ok: true, status: 'resolved' });
  } catch (err) {
    console.error('POST /api/sessions/:sessionKey/end error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/sessions/:sessionKey/rate - Rate a resolved conversation (optional)
app.post('/api/sessions/:sessionKey/rate', async (req, res) => {
  try {
    const { sessionKey } = req.params;
    const { rating } = req.body; // 1-5 or 'helpful'/'unhelpful'
    const resolved = await resolveRequestedCompanyId(req);
    const requestedCompanyId = resolved.companyId;
    
    console.log(`[POST /api/sessions/:sessionKey/rate] Received sessionKey: "${sessionKey}", rating: ${rating}`);

    if (!requestedCompanyId) {
      return res.status(resolved.status).json({ error: resolved.error });
    }
    
    // Validate tenant access
    const tenantCheck = await validateTenantAccess(sessionKey, requestedCompanyId);
    if (!tenantCheck.authorized) {
      if (tenantCheck.reason === 'company_id_missing') {
        return res.status(400).json({ error: 'company_id required (in body or X-Company-Id header)' });
      }
      console.log(`[TENANT ISOLATION] Access denied: ${tenantCheck.reason}`);
      return res.status(403).json({ error: 'access denied' });
    }
    
    if (!rating) {
      return res.status(400).json({ error: 'rating required (1-5 or "helpful"/"unhelpful")' });
    }
    
    //FIX BUG 4 stub: Store rating (minimal implementation for rating UI)
    // In production, this would be stored in a session_ratings table
    console.log(`[RATE] Session ${sessionKey} rated: ${rating}`);
    
    res.json({ ok: true, rating: rating });
  } catch (err) {
    console.error('POST /api/sessions/:sessionKey/rate error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/sessions/:sessionKey/review - Submit structured customer review (5-question survey)
app.post('/api/sessions/:sessionKey/review', async (req, res) => {
  try {
    const { sessionKey } = req.params;
    const {
      satisfaction_score,
      attribute_help_score,
      attribute_understood_score,
      attribute_next_step_score,
      recommend_score,
      written_feedback,
    } = req.body;

    const resolved = await resolveRequestedCompanyId(req);
    const requestedCompanyId = resolved.companyId;

    if (!requestedCompanyId) {
      return res.status(resolved.status).json({ error: resolved.error });
    }

    const tenantCheck = await validateTenantAccess(sessionKey, requestedCompanyId);
    if (!tenantCheck.authorized) {
      if (tenantCheck.reason === 'tenant_mismatch') {
        return res.status(403).json({ error: 'access denied' });
      }
      return res.status(400).json({ error: 'session not found or unauthorized' });
    }

    // Validate all 5 questions are provided and are integers 1-10
    const numericFields = {
      satisfaction_score: Number(satisfaction_score),
      attribute_help_score: Number(attribute_help_score),
      attribute_understood_score: Number(attribute_understood_score),
      attribute_next_step_score: Number(attribute_next_step_score),
    };

    const recommendNumeric =
      recommend_score === undefined || recommend_score === null || recommend_score === ''
        ? null
        : Number(recommend_score);

    // All 4 attributes + recommend required
    const invalidField = Object.entries(numericFields).find(([, value]) => !Number.isInteger(value) || value < 1 || value > 10);
    if (invalidField) {
      return res.status(400).json({ error: `${invalidField[0]} must be an integer between 1 and 10` });
    }
    if (recommendNumeric === null || !Number.isInteger(recommendNumeric) || recommendNumeric < 1 || recommendNumeric > 10) {
      return res.status(400).json({ error: 'recommend_score is required and must be an integer between 1 and 10' });
    }

    const sessionRes = await query(
      'SELECT id, company_id, assigned_agent_id, status FROM chat_sessions WHERE session_key = $1',
      [sessionKey]
    );

    if (sessionRes.rows.length === 0) {
      return res.status(404).json({ error: 'session not found' });
    }

    const sessionRow = sessionRes.rows[0];
    if (String(sessionRow.company_id) !== String(requestedCompanyId)) {
      return res.status(403).json({ error: 'access denied' });
    }

    if (sessionRow.status !== 'resolved') {
      return res.status(400).json({ error: 'review can only be submitted for resolved sessions' });
    }

    const existingReviewRes = await query(
      'SELECT id FROM chat_reviews WHERE session_id = $1 LIMIT 1',
      [sessionRow.id]
    );

    if (existingReviewRes.rows.length > 0) {
      return res.status(409).json({ error: 'review already submitted for this session' });
    }

    const overallSatisfactionDerived = Math.round(
      (
        numericFields.satisfaction_score +
        numericFields.attribute_help_score +
        numericFields.attribute_understood_score +
        numericFields.attribute_next_step_score
      ) / 4
    );

    const insertRes = await query(
      `INSERT INTO chat_reviews
       (session_id, company_id, assigned_agent_id,
        satisfaction_score, attribute_help_score, attribute_understood_score, attribute_next_step_score,
        recommend_score, written_feedback,
        overall_score, helpfulness_score, clarity_score, resolution_score)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       RETURNING *`,
      [
        sessionRow.id,
        sessionRow.company_id,
        sessionRow.assigned_agent_id,
        numericFields.satisfaction_score,
        numericFields.attribute_help_score,
        numericFields.attribute_understood_score,
        numericFields.attribute_next_step_score,
        recommendNumeric,
        (written_feedback || '').trim() || null,
        overallSatisfactionDerived,
        numericFields.attribute_help_score,
        numericFields.attribute_understood_score,
        numericFields.attribute_next_step_score,
      ]
    );
    const review = insertRes.rows[0];

    res.status(201).json({
      ok: true,
      review,
    });
  } catch (err) {
    console.error('POST /api/sessions/:sessionKey/review error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/agent/reviews - Get current agent review stats and reviews
app.get('/api/agent/reviews', async (req, res) => {
  try {
    const resolved = await resolveRequestedCompanyId(req);
    const requestedCompanyId = resolved.companyId;

    if (!requestedCompanyId) {
      return res.status(resolved.status).json({ error: resolved.error });
    }

    const agentName = (req.query.agent_name || req.query.agentName || '').trim();
    if (!agentName) {
      return res.status(400).json({ error: 'agent_name required' });
    }

    const agentRes = await query(
      `SELECT id, name
       FROM agents
       WHERE company_id = $1 AND LOWER(name) = LOWER($2)
       LIMIT 1`,
      [requestedCompanyId, agentName]
    );

    if (agentRes.rows.length === 0) {
      return res.json({
        agent: { name: agentName, id: null },
        averages: {
          overall_satisfaction: null,
          recommend: null,
          satisfaction: null,
          attribute_help: null,
          attribute_understood: null,
          attribute_next_step: null,
          total_reviews: 0
        },
        reviews: [],
      });
    }

    const agent = agentRes.rows[0];

    const avgRes = await query(
      `SELECT
         ROUND(
           AVG((COALESCE(cr.satisfaction_score, 0) + COALESCE(cr.attribute_help_score, 0) + 
                COALESCE(cr.attribute_understood_score, 0) + COALESCE(cr.attribute_next_step_score, 0)) / 4.0)::numeric, 2
         ) AS overall_satisfaction,
         ROUND(AVG(cr.recommend_score)::numeric, 2) AS recommend,
         ROUND(AVG(cr.satisfaction_score)::numeric, 2) AS satisfaction,
         ROUND(AVG(cr.attribute_help_score)::numeric, 2) AS attribute_help,
         ROUND(AVG(cr.attribute_understood_score)::numeric, 2) AS attribute_understood,
         ROUND(AVG(cr.attribute_next_step_score)::numeric, 2) AS attribute_next_step,
         COUNT(*)::int AS total_reviews
       FROM chat_reviews cr
       WHERE cr.company_id = $1 AND cr.assigned_agent_id = $2 
         AND cr.satisfaction_score IS NOT NULL AND cr.attribute_help_score IS NOT NULL 
         AND cr.attribute_understood_score IS NOT NULL AND cr.attribute_next_step_score IS NOT NULL`,
      [requestedCompanyId, agent.id]
    );

    const reviewsRes = await query(
      `SELECT
         cr.id,
         cs.session_key,
         cr.satisfaction_score,
         cr.attribute_help_score,
         cr.attribute_understood_score,
         cr.attribute_next_step_score,
         cr.recommend_score,
         ROUND(
           ((COALESCE(cr.satisfaction_score, 0) + COALESCE(cr.attribute_help_score, 0) + 
             COALESCE(cr.attribute_understood_score, 0) + COALESCE(cr.attribute_next_step_score, 0)) / 4.0)::numeric, 2
         ) AS overall_satisfaction,
         cr.written_feedback,
         cr.created_at
       FROM chat_reviews cr
       JOIN chat_sessions cs ON cs.id = cr.session_id
       WHERE cr.company_id = $1 AND cr.assigned_agent_id = $2
       ORDER BY cr.created_at DESC
       LIMIT 100`,
      [requestedCompanyId, agent.id]
    );

    res.json({
      agent,
      averages: avgRes.rows[0] || {
        overall_satisfaction: null,
        recommend: null,
        satisfaction: null,
        attribute_help: null,
        attribute_understood: null,
        attribute_next_step: null,
        total_reviews: 0,
      },
      reviews: reviewsRes.rows,
    });
  } catch (err) {
    console.error('GET /api/agent/reviews error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/sessions/:sessionKey/messages', async (req, res) => {
  try {
    const { sessionKey } = req.params;
    const resolved = await resolveRequestedCompanyId(req);
    const requestedCompanyId = resolved.companyId;
    
    console.log(`[GET /api/sessions/:sessionKey/messages] Received sessionKey: "${sessionKey}", company_id: ${requestedCompanyId}`);

    if (!requestedCompanyId) {
      return res.status(resolved.status).json({ error: resolved.error });
    }
    
    // Step 7: Validate tenant access (without leaking session existence)
    const tenantCheck = await validateTenantAccess(sessionKey, requestedCompanyId);
    if (!tenantCheck.authorized) {
      if (tenantCheck.reason === 'company_id_missing') {
        return res.status(400).json({ error: 'company_id required (in body or X-Company-Id header)' });
      }
      console.log(`[TENANT ISOLATION] Access denied: ${tenantCheck.reason}`);
      return res.status(403).json({ error: 'access denied' });
    }
    
    // Resolve session_id from session_key
    console.log(`[GET] Resolving session_id for session_key: "${sessionKey}"`);
    const sessionRes = await query(
      'SELECT id FROM chat_sessions WHERE session_key = $1',
      [sessionKey]
    );
    const session_id = sessionRes.rows[0].id;
    console.log(`[GET] Resolved session_id: ${session_id}`);
    
    const result = await query(
      'SELECT * FROM messages WHERE session_id = $1 ORDER BY created_at ASC',
      [session_id]
    );
    res.json(result.rows);
  } catch (err) {
    console.error('GET /api/sessions/:sessionKey/messages error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// D) Get session status (includes agent_active state for widget)
app.get('/api/sessions/:sessionKey/status', async (req, res) => {
  try {
    const { sessionKey } = req.params;
    const resolved = await resolveRequestedCompanyId(req);
    const requestedCompanyId = resolved.companyId;

    if (!requestedCompanyId) {
      return res.status(resolved.status).json({ error: resolved.error });
    }
    
    // Validate tenant access
    const tenantCheck = await validateTenantAccess(sessionKey, requestedCompanyId);
    if (!tenantCheck.authorized) {
      if (tenantCheck.reason === 'company_id_missing') {
        return res.status(400).json({ error: 'company_id required (in body or X-Company-Id header)' });
      }
      return res.status(403).json({ error: 'access denied' });
    }
    
    const result = await query(
      'SELECT status, assigned_agent_id FROM chat_sessions WHERE session_key = $1',
      [sessionKey]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'session not found' });
    }
    
    const session = result.rows[0];
    res.json({
      status: session.status,
      agent_active: session.assigned_agent_id !== null,
      assigned_agent_id: session.assigned_agent_id
    });
  } catch (err) {
    console.error('GET /api/sessions/:sessionKey/status error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Step 5: AI service endpoint
// Step 6: Escalation logic
// Step 7: Tenant isolation
app.post('/api/sessions/:sessionKey/ai-reply', async (req, res) => {
  try {
    const { sessionKey } = req.params;
    const resolved = await resolveRequestedCompanyId(req);
    const requestedCompanyId = resolved.companyId;
    
    console.log(`[POST /api/sessions/:sessionKey/ai-reply] Received sessionKey: "${sessionKey}", company_id: ${requestedCompanyId}`);

    if (!requestedCompanyId) {
      return res.status(resolved.status).json({ error: resolved.error });
    }
    
    // Step 7: Validate tenant access (without leaking session existence)
    const tenantCheck = await validateTenantAccess(sessionKey, requestedCompanyId);
    if (!tenantCheck.authorized) {
      if (tenantCheck.reason === 'company_id_missing') {
        return res.status(400).json({ error: 'company_id required (in body or X-Company-Id header)' });
      }
      console.log(`[TENANT ISOLATION] Access denied: ${tenantCheck.reason}`);
      return res.status(403).json({ error: 'access denied' });
    }
    
    // Resolve session_id from session_key
    const sessionRes = await query(
      'SELECT id, status, assigned_agent_id FROM chat_sessions WHERE session_key = $1',
      [sessionKey]
    );
    const session_id = sessionRes.rows[0].id;
    const aiSessionStatus = sessionRes.rows[0].status;
    const assigned_agent_id = sessionRes.rows[0].assigned_agent_id;
    console.log(`[AI] Resolved session_id: ${session_id}, status: ${aiSessionStatus}, assigned_agent_id: ${assigned_agent_id}`);

    // Hard-stop: no AI reply on resolved sessions
    if (aiSessionStatus === 'resolved') {
      return res.json({ skipped: true, reason: 'session_resolved' });
    }
    
    // D) Hard-stop AI: if agent has taken over, skip AI generation
    if (assigned_agent_id !== null) {
      console.log(`[AI] Session has agent (ID: ${assigned_agent_id}) - AI STOPPED`);
      return res.json({
        skipped: true,
        reason: 'agent_taken_over',
        agent_active: true,
        message: null
      });
    }
    
    // Get the latest user message
    const latestUserRes = await query(
      'SELECT content FROM messages WHERE session_id = $1 AND sender = $2 ORDER BY created_at DESC LIMIT 1',
      [session_id, 'customer']
    );
    if (latestUserRes.rows.length === 0) {
      console.log(`[AI] No user message found in session ${session_id}`);
      return res.status(400).json({ error: 'no user message in session' });
    }
    const userMessage = latestUserRes.rows[0].content;
    console.log(`[AI] Latest user message: "${userMessage}"`);
    
    // Get the company_id for this session (for company-scoped KB lookup)
    const sessionCompanyRes = await query(
      'SELECT company_id FROM chat_sessions WHERE id = $1',
      [session_id]
    );
    const sessionCompanyId = sessionCompanyRes.rows[0].company_id;
    
    // Step 6.5: Call AI service with company_id to use company's KB
    const aiResult = await findAnswer(userMessage, sessionCompanyId, query);
    console.log(`[AI] AI result - confidence: ${aiResult.confidence.toFixed(2)}, kb_sources: ${aiResult.kb_sources.length}, answer: "${aiResult.answer}"`);
    
    // Step 6: Check escalation triggers
    const escalationCheck = checkEscalation(userMessage, aiResult.confidence);
    console.log(`[AI] Escalation check - shouldEscalate: ${escalationCheck.shouldEscalate}, reason: ${escalationCheck.reason}`);
    
    // Store AI reply as a message
    const aiMessageRes = await query(
      'INSERT INTO messages (session_id, sender, role, content) VALUES ($1, $2, $3, $4) RETURNING *',
      [session_id, 'ai', 'assistant', aiResult.answer]
    );
    const aiMessage = aiMessageRes.rows[0];
    console.log(`[AI] Stored AI message with id: ${aiMessage.id}`);
    
    // Handle escalation if needed
    if (escalationCheck.shouldEscalate) {
      // Insert escalation event
      await query(
        'INSERT INTO escalation_events (session_id, reason, metadata) VALUES ($1, $2, $3)',
        [session_id, escalationCheck.reason, JSON.stringify(escalationCheck.metadata)]
      );
      console.log(`[ESCALATION] Escalation event inserted for session ${session_id}`);
      
      // Update session status to escalated
      await query(
        'UPDATE chat_sessions SET status = $1, updated_at = NOW() WHERE id = $2',
        ['escalated', session_id]
      );
      console.log(`[ESCALATION] Session ${session_id} status updated to "escalated"`);
      
      // Broadcast escalation event to WebSocket clients
      if (rooms[sessionKey]) {
        const escalationEvent = {
          type: 'session_escalated',
          sessionKey: sessionKey,
          reason: escalationCheck.reason
        };
        // Send to widget clients
        if (rooms[sessionKey].widget) {
          rooms[sessionKey].widget.forEach(ws => {
            if (ws.readyState === ws.OPEN) {
              ws.send(JSON.stringify(escalationEvent));
            }
          });
        }
        // Send to agent clients
        if (rooms[sessionKey].agent) {
          rooms[sessionKey].agent.forEach(ws => {
            if (ws.readyState === ws.OPEN) {
              ws.send(JSON.stringify(escalationEvent));
            }
          });
        }
      };
      
      // Step 6.5: Return response with kb_sources as array
      res.json({
        message: aiMessage,
        confidence: aiResult.confidence,
        kb_sources: aiResult.kb_sources,
        kb_match: aiResult.kb_sources.length > 0,
        escalate: true,
        escalation_reason: escalationCheck.reason
      });
    } else {
      // Return normal response without escalation
      res.json({
        message: aiMessage,
        confidence: aiResult.confidence,
        kb_sources: aiResult.kb_sources,
        kb_match: aiResult.kb_sources.length > 0,
        escalate: false
      });
    }
  } catch (err) {
    console.error('POST /api/sessions/:sessionKey/ai-reply error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Step 6.5: Knowledge Base CRUD endpoints (SaaS multi-tenant, company-scoped by api_key)

// GET /api/kb/articles?companyKey=... - List KB articles for company
app.get('/api/kb/articles', async (req, res) => {
  try {
    const { companyKey, include_inactive } = req.query;
    
    const companyId = await getCompanyIdFromKey(companyKey);
    if (!companyId) {
      return res.status(401).json({ error: 'Invalid or missing companyKey' });
    }
    
    // Build query based on include_inactive flag
    let whereClause = 'company_id = $1';
    const params = [companyId];
    
    if (!include_inactive || include_inactive !== 'true') {
      whereClause += ' AND is_active = true';
    }
    
    const result = await query(
      `SELECT id, company_id, title, content, tags, is_active, created_at, updated_at 
       FROM knowledge_base_articles 
       WHERE ${whereClause}
       ORDER BY created_at DESC`,
      params
    );
    
    res.json(result.rows);
  } catch (err) {
    console.error('GET /api/kb/articles error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/kb/articles?companyKey=... - Create KB article
app.post('/api/kb/articles', async (req, res) => {
  try {
    const { companyKey } = req.query;
    const { title, content, tags, is_active } = req.body;
    
    // Validate input
    if (!title || !content) {
      return res.status(400).json({ error: 'title and content are required' });
    }
    
    const companyId = await getCompanyIdFromKey(companyKey);
    if (!companyId) {
      return res.status(401).json({ error: 'Invalid or missing companyKey' });
    }
    
    // Convert tags to array if provided
    const tagsArray = tags ? Array.isArray(tags) ? tags : [tags] : null;
    const isActive = is_active !== undefined ? is_active : true;
    
    const result = await query(
      `INSERT INTO knowledge_base_articles (company_id, title, content, tags, is_active, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, NOW(), NOW())
       RETURNING id, company_id, title, content, tags, is_active, created_at, updated_at`,
      [companyId, title, content, tagsArray, isActive]
    );
    
    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('POST /api/kb/articles error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/kb/articles/:id?companyKey=... - Update KB article
app.put('/api/kb/articles/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { companyKey } = req.query;
    const { title, content, tags, is_active } = req.body;
    
    const companyId = await getCompanyIdFromKey(companyKey);
    if (!companyId) {
      return res.status(401).json({ error: 'Invalid or missing companyKey' });
    }
    
    // Check if article exists and belongs to this company
    const articleRes = await query(
      'SELECT id, company_id FROM knowledge_base_articles WHERE id = $1',
      [id]
    );
    
    if (articleRes.rows.length === 0) {
      return res.status(404).json({ error: 'Article not found' });
    }
    
    const article = articleRes.rows[0];
    if (article.company_id !== companyId) {
      return res.status(403).json({ error: 'Article belongs to another company' });
    }
    
    // Build update query dynamically based on provided fields
    const updates = [];
    const params = [];
    let paramIndex = 1;
    
    if (title !== undefined) {
      updates.push(`title = $${paramIndex++}`);
      params.push(title);
    }
    if (content !== undefined) {
      updates.push(`content = $${paramIndex++}`);
      params.push(content);
    }
    if (tags !== undefined) {
      const tagsArray = Array.isArray(tags) ? tags : [tags];
      updates.push(`tags = $${paramIndex++}`);
      params.push(tagsArray);
    }
    if (is_active !== undefined) {
      updates.push(`is_active = $${paramIndex++}`);
      params.push(is_active);
    }
    
    // Always update the updated_at timestamp
    updates.push(`updated_at = NOW()`);
    params.push(id);
    
    if (updates.length === 1) {
      // Only updated_at, nothing to update
      return res.status(400).json({ error: 'No fields to update' });
    }
    
    const updateQuery = `UPDATE knowledge_base_articles SET ${updates.join(', ')} WHERE id = $${paramIndex} RETURNING id, company_id, title, content, tags, is_active, created_at, updated_at`;
    const result = await query(updateQuery, params);
    
    res.json(result.rows[0]);
  } catch (err) {
    console.error('PUT /api/kb/articles/:id error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/kb/articles/:id?companyKey=... - Delete KB article
app.delete('/api/kb/articles/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { companyKey } = req.query;
    
    const companyId = await getCompanyIdFromKey(companyKey);
    if (!companyId) {
      return res.status(401).json({ error: 'Invalid or missing companyKey' });
    }
    
    // Check if article exists and belongs to this company
    const articleRes = await query(
      'SELECT id, company_id FROM knowledge_base_articles WHERE id = $1',
      [id]
    );
    
    if (articleRes.rows.length === 0) {
      return res.status(404).json({ error: 'Article not found' });
    }
    
    const article = articleRes.rows[0];
    if (article.company_id !== companyId) {
      return res.status(403).json({ error: 'Article belongs to another company' });
    }
    
    await query('DELETE FROM knowledge_base_articles WHERE id = $1', [id]);
    
    res.status(204).send();
  } catch (err) {
    console.error('DELETE /api/kb/articles/:id error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Step 9: Agent Dashboard API endpoints

// GET /api/agent/sessions - List sessions for agent inbox
app.get('/api/agent/sessions', async (req, res) => {
  try {
    const requestedCompanyId = getCompanyIdFromRequest(req);
    if (!requestedCompanyId) {
      return res.status(400).json({ error: 'company_id required (in body or X-Company-Id header)' });
    }

    const { status = 'open', limit = 50, offset = 0 } = req.query;

    // Validate status parameter
    if (!['open', 'escalated', 'resolved'].includes(status)) {
      return res.status(400).json({ error: 'status must be open, escalated, or resolved' });
    }

    // FIX BUG 5: Proper inbox routing
    // - Inbox (status='open'): All open sessions (including taken-over ones with assigned_agent_id)
    // - Escalated: Sessions waiting for agent (status='escalated' AND assigned_agent_id IS NULL)
    let whereClause = 'cs.company_id = $1 AND cs.status = $2';
    let params = [requestedCompanyId, status];
    
    // For escalated sessions, only show those not yet taken over
    if (status === 'escalated') {
      whereClause += ' AND cs.assigned_agent_id IS NULL';
    }

    // Get sessions with latest message info
    const sessionsRes = await query(`
      SELECT
        cs.id,
        cs.session_key,
        cs.status,
        cs.assigned_agent_id,
        a.name as assigned_agent_name,
        cs.created_at,
        cs.updated_at,
        m.content as last_message_preview,
        m.created_at as last_message_at,
        m.sender as last_message_sender
      FROM chat_sessions cs
      LEFT JOIN agents a ON a.id = cs.assigned_agent_id
      LEFT JOIN LATERAL (
        SELECT session_id, content, created_at, sender
        FROM messages
        WHERE session_id = cs.id
        ORDER BY created_at DESC
        LIMIT 1
      ) m ON true
      WHERE ${whereClause}
      ORDER BY cs.updated_at DESC
      LIMIT $3 OFFSET $4
    `, [...params, parseInt(limit), parseInt(offset)]);

    res.json(sessionsRes.rows);
  } catch (err) {
    console.error('GET /api/agent/sessions error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/agent/sessions/:sessionKey - Get session details
app.get('/api/agent/sessions/:sessionKey', async (req, res) => {
  try {
    const { sessionKey } = req.params;
    const requestedCompanyId = getCompanyIdFromRequest(req);
    if (!requestedCompanyId) {
      return res.status(400).json({ error: 'company_id required (in body or X-Company-Id header)' });
    }

    // Validate tenant access
    const tenantCheck = await validateTenantAccess(sessionKey, requestedCompanyId);
    if (!tenantCheck.authorized) {
      return res.status(403).json({ error: 'access denied' });
    }

    // Get session details
    const sessionRes = await query(`
      SELECT cs.id, cs.session_key, cs.status, cs.assigned_agent_id, a.name as assigned_agent_name, cs.created_at, cs.updated_at
      FROM chat_sessions
      cs
      LEFT JOIN agents a ON a.id = cs.assigned_agent_id
      WHERE session_key = $1
    `, [sessionKey]);

    if (sessionRes.rows.length === 0) {
      return res.status(404).json({ error: 'session not found' });
    }

    res.json(sessionRes.rows[0]);
  } catch (err) {
    console.error('GET /api/agent/sessions/:sessionKey error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/agent/sessions/:sessionKey/takeover - Take over session
app.post('/api/agent/sessions/:sessionKey/takeover', async (req, res) => {
  try {
    const { sessionKey } = req.params;
    const { agent_name, team_name, operation_name } = req.body || {};
    const requestedCompanyId = getCompanyIdFromRequest(req);

    if (!requestedCompanyId) {
      return res.status(400).json({ error: 'company_id required (in body or X-Company-Id header)' });
    }

    // Validate tenant access
    const tenantCheck = await validateTenantAccess(sessionKey, requestedCompanyId);
    if (!tenantCheck.authorized) {
      return res.status(403).json({ error: 'access denied' });
    }

    let agentId = null;
    let resolvedAgentName = String(agent_name || '').trim();

    if (!resolvedAgentName) {
      const routed = await findNextAvailableAgentForCompany(requestedCompanyId, { teamName: team_name || '', operationName: operation_name || '', sessionKey });
      if (!routed) {
        return res.status(403).json({ error: 'No eligible agents are available for routing right now. Try again later or reassign manually.' });
      }
      agentId = routed.id;
      resolvedAgentName = routed.name;
    } else {
      try {
        const agentRes = await query(`
          SELECT id FROM agents
          WHERE company_id = $1 AND LOWER(name) = LOWER($2)
          LIMIT 1
        `, [requestedCompanyId, resolvedAgentName]);

        if (agentRes.rows.length > 0) {
          agentId = agentRes.rows[0].id;
        } else {
          const createRes = await query(`
            INSERT INTO agents (company_id, name, role, created_at)
            VALUES ($1, $2, 'agent', NOW())
            RETURNING id
          `, [requestedCompanyId, resolvedAgentName]);
          agentId = createRes.rows[0].id;
        }
      } catch (err) {
        console.error('[TAKEOVER] Agent lookup/create error:', err.message);
        agentId = Math.abs(resolvedAgentName.split('').reduce((acc, c) => acc + c.charCodeAt(0), 0)) % 10000;
      }
    }

    await ensureCompanySettings(requestedCompanyId);
    const workload = await getAgentWorkloadSnapshot(requestedCompanyId, agentId);
    if (workload.activeCount >= workload.maxActiveChats) {
      return res.status(403).json({
        error: `You are currently handling the maximum of ${workload.maxActiveChats} active chats. Resolve or transfer a conversation before taking another.`
      });
    }
    if (workload.pendingCount >= workload.maxPendingEscalations) {
      return res.status(403).json({
        error: `You are currently at the maximum of ${workload.maxPendingEscalations} pending escalations.`
      });
    }

    console.log(`[TAKEOVER] Session ${sessionKey} assigned to agent ${resolvedAgentName} (ID: ${agentId})`);

    // Update session assignment AND change status to 'open' so it moves to agent inbox
    const updateRes = await query(`
      UPDATE chat_sessions
      SET assigned_agent_id = $1, status = 'open', updated_at = NOW()
      WHERE session_key = $2
      RETURNING id, session_key, status, assigned_agent_id, updated_at
    `, [agentId, sessionKey]);

    if (updateRes.rows.length === 0) {
      return res.status(404).json({ error: 'session not found' });
    }

    // Broadcast session update to WebSocket clients
    broadcastSessionUpdate(sessionKey, {
      session_key: sessionKey,
      status: updateRes.rows[0].status,
      assigned_agent_id: updateRes.rows[0].assigned_agent_id,
      updated_at: updateRes.rows[0].updated_at
    });
    
    // C) Send agent_joined event to widget with agentName
    if (rooms[sessionKey] && rooms[sessionKey].widget) {
      const joinMessage = {
        type: 'agent_joined',
        sessionKey: sessionKey,
        agentName: getFirstName(agent_name),
        agentId: agentId,
        eventId: `agent_joined:${sessionKey}:${agentId}:${updateRes.rows[0].updated_at?.toISOString?.() || Date.now()}`,
        eventTs: updateRes.rows[0].updated_at
      };
      console.log(`[TAKEOVER] Broadcasting agent_joined to ${rooms[sessionKey].widget.length} widget client(s), agentName: ${agent_name}`);
      rooms[sessionKey].widget.forEach(ws => {
        if (ws.readyState === ws.OPEN) {
          ws.send(JSON.stringify(joinMessage));
        }
      });
    } else {
      console.log(`[TAKEOVER] No widget clients in room ${sessionKey} for agent_joined broadcast`);
    }

    res.json({
      ...updateRes.rows[0],
      agent_active: true,
      assigned_agent_name: resolvedAgentName
    });
  } catch (err) {
    console.error('POST /api/agent/sessions/:sessionKey/takeover error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/agent/sessions/:sessionKey/status - Change session status
app.patch('/api/agent/sessions/:sessionKey/status', async (req, res) => {
  try {
    const { sessionKey } = req.params;
    const { status } = req.body;
    const requestedCompanyId = getCompanyIdFromRequest(req);

    if (!requestedCompanyId) {
      return res.status(400).json({ error: 'company_id required (in body or X-Company-Id header)' });
    }

    if (!status || !['open', 'escalated', 'resolved'].includes(status)) {
      return res.status(400).json({ error: 'status must be open, escalated, or resolved' });
    }

    // Validate tenant access
    const tenantCheck = await validateTenantAccess(sessionKey, requestedCompanyId);
    if (!tenantCheck.authorized) {
      return res.status(403).json({ error: 'access denied' });
    }

    // Update session status
    const updateRes = await query(`
      UPDATE chat_sessions
      SET status = $1, updated_at = NOW()
      WHERE session_key = $2
      RETURNING id, session_key, status, assigned_agent_id, updated_at
    `, [status, sessionKey]);

    if (updateRes.rows.length === 0) {
      return res.status(404).json({ error: 'session not found' });
    }

    // Broadcast session update to WebSocket clients
    broadcastSessionUpdate(sessionKey, {
      session_key: sessionKey,
      status: updateRes.rows[0].status,
      assigned_agent_id: updateRes.rows[0].assigned_agent_id,
      updated_at: updateRes.rows[0].updated_at
    });

    res.json(updateRes.rows[0]);
  } catch (err) {
    console.error('PATCH /api/agent/sessions/:sessionKey/status error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// WebSocket broadcast helper for session updates
function broadcastSessionUpdate(sessionKey, updateData) {
  if (rooms[sessionKey]) {
    const sessionStatusMessage = JSON.stringify({
      type: 'session_status',
      sessionKey,
      session: updateData,
    });

    const legacySessionUpdateMessage = JSON.stringify({
      type: 'session_update',
      session: updateData,
    });

    // Send to all clients in the session room
    [...(rooms[sessionKey].widget || []), ...(rooms[sessionKey].agent || [])].forEach(ws => {
      if (ws.readyState === ws.OPEN) {
        ws.send(sessionStatusMessage);
        ws.send(legacySessionUpdateMessage);
      }
    });
  }
}

// ============================================================
// Phase 3: KB Article CRUD APIs
// ============================================================
const KBService = require('./db_kb');

// POST /api/kb/articles - Create new KB article
app.post('/api/kb/articles', async (req, res) => {
  try {
    const companyId = getCompanyIdFromRequest(req);
    if (!companyId) {
      return res.status(400).json({ error: 'company_id required' });
    }

    const { title, content, intents, keywords, category } = req.body;
    if (!title || !content) {
      return res.status(400).json({ error: 'title and content required' });
    }

    const article = await KBService.createArticle(companyId, {
      title, content, intents, keywords, category
    });

    res.status(201).json(article);
  } catch (err) {
    console.error('POST /api/kb/articles error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/kb/articles - List KB articles
app.get('/api/kb/articles', async (req, res) => {
  try {
    const companyId = getCompanyIdFromRequest(req);
    if (!companyId) {
      return res.status(400).json({ error: 'company_id required' });
    }

    const { limit, offset, search, category } = req.query;
    const articles = await KBService.getArticles(companyId, {
      limit: parseInt(limit) || 50,
      offset: parseInt(offset) || 0,
      search: search || '',
      category: category || null
    });

    res.json(articles);
  } catch (err) {
    console.error('GET /api/kb/articles error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/kb/articles/:articleId - Get single article
app.get('/api/kb/articles/:articleId', async (req, res) => {
  try {
    const companyId = getCompanyIdFromRequest(req);
    if (!companyId) {
      return res.status(400).json({ error: 'company_id required' });
    }

    const article = await KBService.getArticle(parseInt(req.params.articleId), companyId);
    if (!article) {
      return res.status(404).json({ error: 'article not found' });
    }

    res.json(article);
  } catch (err) {
    console.error('GET /api/kb/articles/:articleId error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/kb/articles/:articleId - Update article
app.put('/api/kb/articles/:articleId', async (req, res) => {
  try {
    const companyId = getCompanyIdFromRequest(req);
    if (!companyId) {
      return res.status(400).json({ error: 'company_id required' });
    }

    const { title, content, intents, keywords, category } = req.body;
    if (!title || !content) {
      return res.status(400).json({ error: 'title and content required' });
    }

    const article = await KBService.updateArticle(
      parseInt(req.params.articleId),
      companyId,
      { title, content, intents, keywords, category }
    );

    res.json(article);
  } catch (err) {
    console.error('PUT /api/kb/articles/:articleId error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/kb/articles/:articleId - Delete article
app.delete('/api/kb/articles/:articleId', async (req, res) => {
  try {
    const companyId = getCompanyIdFromRequest(req);
    if (!companyId) {
      return res.status(400).json({ error: 'company_id required' });
    }

    const result = await KBService.deleteArticle(
      parseInt(req.params.articleId),
      companyId
    );

    res.json(result);
  } catch (err) {
    console.error('DELETE /api/kb/articles/:articleId error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/kb/articles/:articleId/vote - Record KB vote (helpful/unhelpful)
app.post('/api/kb/articles/:articleId/vote', async (req, res) => {
  try {
    const companyId = getCompanyIdFromRequest(req);
    if (!companyId) {
      return res.status(400).json({ error: 'company_id required' });
    }

    const { helpful } = req.body;
    if (typeof helpful !== 'boolean') {
      return res.status(400).json({ error: 'helpful boolean required' });
    }

    await KBService.recordVote(parseInt(req.params.articleId), companyId, helpful);
    res.json({ ok: true });
  } catch (err) {
    console.error('POST /api/kb/articles/:articleId/vote error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/kb/pack - Get relevant KB articles for session before escalation
app.get('/api/kb/pack', async (req, res) => {
  try {
    const companyId = getCompanyIdFromRequest(req);
    if (!companyId) {
      return res.status(400).json({ error: 'company_id required' });
    }

    const { sessionKey, intent, message } = req.query;
    if (!sessionKey || !intent || !message) {
      return res.status(400).json({ error: 'sessionKey, intent, and message required' });
    }

    // Validate tenant access
    const tenantCheck = await validateTenantAccess(sessionKey, companyId);
    if (!tenantCheck.authorized) {
      return res.status(403).json({ error: 'access denied' });
    }

    // Get top 3 relevant KBs
    const kbPack = await KBService.getRelevantArticles(companyId, {
      intent,
      message,
      confidence: parseFloat(req.query.confidence) || 0.5
    });

    res.json(kbPack);
  } catch (err) {
    console.error('GET /api/kb/pack error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

const port = process.env.PORT || 3000;

// Step 8: WebSocket realtime messaging setup
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

// Store active WebSocket connections by session_key
// rooms[sessionKey] = { widget: [ws1, ws2, ...], agent: [ws3, ws4, ...] }
const rooms = {};

// Authentication handler for WebSocket connections
async function authenticateWS(ws, message) {
  try {
    if (!message.companyKey || !message.session_key || !message.role) {
      ws.close(1008, 'Missing auth fields');
      return null;
    }

    // Validate companyKey and get company_id
    const companyId = await getCompanyIdFromKey(message.companyKey);
    if (!companyId) {
      ws.close(1008, 'Invalid companyKey');
      return null;
    }

    // Validate that session_key belongs to this company_id
    const sessionRes = await query(
      'SELECT id, company_id FROM chat_sessions WHERE session_key = $1',
      [message.session_key]
    );

    if (sessionRes.rows.length === 0) {
      ws.close(1008, 'Session not found or unauthorized');
      return null;
    }

    const session = sessionRes.rows[0];
    if (session.company_id !== companyId) {
      console.log(`[WS] Tenant mismatch: session ${message.session_key} (company ${session.company_id}) attempted as company ${companyId}`);
      ws.close(1008, 'Session not found or unauthorized');
      return null;
    }

    // Valid authentication
    console.log(`[WS] Connected: role=${message.role}, session=${message.session_key}, company=${companyId}`);
    return { sessionKey: message.session_key, role: message.role, companyId, sessionId: session.id };
  } catch (err) {
    console.error('[WS] Auth error:', err.message);
    ws.close(1011, 'Server error');
    return null;
  }
}

// Broadcast message to a room
function broadcastToRoom(sessionKey, role, messageData) {
  if (!rooms[sessionKey]) {
    console.log(`[BROADCAST] No room for sessionKey: ${sessionKey}`);
    return;
  }

  const widgetClients = rooms[sessionKey].widget || [];
  const agentClients = rooms[sessionKey].agent || [];
  console.log(`[BROADCAST] Broadcasting type=message_created to room: ${sessionKey}, widget=${widgetClients.length}, agent=${agentClients.length}`);

  [...widgetClients, ...agentClients].forEach(client => {
    if (client.readyState === client.OPEN) {
      client.send(JSON.stringify({
        type: 'message_created',
        sessionKey: sessionKey,
        message: messageData
      }));
    }
  });
}

// WebSocket connection handler
wss.on('connection', (ws, req) => {
  let client = null;
  try {
    const reqUrl = req && req.url ? req.url : '/ws';
    const parsed = new URL(reqUrl, 'http://localhost');
    console.log(`[WS CONNECT] path=${parsed.pathname}, query=${parsed.search || '(none)'}`);
  } catch (err) {
    console.log('[WS CONNECT] Unable to parse connection query params');
  }

  ws.on('message', async (data) => {
    try {
      const message = JSON.parse(data);

      // Step 1: Auth message (first message MUST be auth)
      if (message.type === 'auth') {
        if (client !== null) {
          ws.close(1008, 'Already authenticated');
          return;
        }

        client = await authenticateWS(ws, message);
        if (client === null) return; // Connection already closed

        // Send authed response
        ws.send(JSON.stringify({ type: 'authed', ok: true }));

        // Add to room
        if (!rooms[client.sessionKey]) {
          rooms[client.sessionKey] = { widget: [], agent: [] };
        }
        rooms[client.sessionKey][client.role].push(ws);
        console.log(`[WS JOIN] Client joined room: ${client.sessionKey}, role: ${client.role}, companyId: ${client.companyId}, total in room: widget=${rooms[client.sessionKey].widget.length}, agent=${rooms[client.sessionKey].agent.length}`);
        return;
      }

      // All other messages require prior auth
      if (client === null) {
        ws.close(1008, 'Must authenticate first');
        return;
      }

      // Step 2: Message event
      if (message.type === 'message') {
        const { sender, role, content } = message;
        if (!sender || !role || !content) {
          ws.send(JSON.stringify({ type: 'error', error: 'Invalid message format' }));
          return;
        }

        // Persist message to DB
        try {
          const msgRes = await query(
            `INSERT INTO messages (session_id, sender, role, content) 
             VALUES ($1, $2, $3, $4) 
             RETURNING id, session_id, sender, role, content, created_at`,
            [client.sessionId, sender, role, content]
          );
          
          const storedMessage = msgRes.rows[0];
          console.log(`[WS] Message stored: session=${client.sessionKey}, sender=${sender}, id=${storedMessage.id}`);

          // Broadcast to other role in room
          broadcastToRoom(client.sessionKey, client.role, storedMessage);

        } catch (err) {
          console.error('[WS] Message persist error:', err.message);
          ws.send(JSON.stringify({ type: 'error', error: 'Failed to store message' }));
        }
        return;
      }

    } catch (err) {
      console.error('[WS] Message parse error:', err.message);
      ws.send(JSON.stringify({ type: 'error', error: 'Invalid JSON' }));
    }
  });

  ws.on('close', () => {
    if (client) {
      console.log(`[WS] Disconnected: role=${client.role}, session=${client.sessionKey}`);
      if (rooms[client.sessionKey] && rooms[client.sessionKey][client.role]) {
        rooms[client.sessionKey][client.role] = rooms[client.sessionKey][client.role].filter(c => c !== ws);
        if (rooms[client.sessionKey].widget.length === 0 && rooms[client.sessionKey].agent.length === 0) {
          delete rooms[client.sessionKey];
        }
      }
    }
  });

  ws.on('error', (err) => {
    console.error('[WS] Connection error:', err.message);
  });
});

initTables()
  .then(() => {
    server.listen(port, () => console.log(`API server listening on ${port}`));
  })
  .catch((err) => {
    console.error('Failed to initialize database on startup:', err.message);
    process.exit(1);
  });
