const { Pool } = require('pg');
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../../.env') });


const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.warn('DATABASE_URL not set; DB operations will fail until configured.');
}

const pool = new Pool({ connectionString });

async function query(text, params) {
  return pool.query(text, params);
}

async function initTables() {
  // Create minimal tables required by Step 3
  const queries = [
    `
    CREATE TABLE IF NOT EXISTS companies (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      api_key TEXT UNIQUE NOT NULL,
      created_at TIMESTAMP DEFAULT NOW()
    )
    `,
    `
    CREATE TABLE IF NOT EXISTS agents (
      id SERIAL PRIMARY KEY,
      company_id INTEGER REFERENCES companies(id),
      name TEXT NOT NULL,
      email TEXT UNIQUE,
      password_hash TEXT,
      role TEXT NOT NULL DEFAULT 'agent',
      team_name TEXT,
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_at TIMESTAMP DEFAULT NOW()
    )
    `,
    `
    CREATE TABLE IF NOT EXISTS chat_sessions (
      id SERIAL PRIMARY KEY,
      company_id INTEGER REFERENCES companies(id),
      session_key TEXT UNIQUE,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'escalated', 'resolved')),
      assigned_agent_id INT NULL,
      created_at TIMESTAMP DEFAULT NOW(),
      updated_at TIMESTAMP DEFAULT NOW()
    )
    `,
    `
    CREATE TABLE IF NOT EXISTS messages (
      id SERIAL PRIMARY KEY,
      session_id INTEGER REFERENCES chat_sessions(id) ON DELETE CASCADE,
      sender TEXT,
      role TEXT,
      content TEXT,
      created_at TIMESTAMP DEFAULT NOW()
    )
    `,
    `
    CREATE TABLE IF NOT EXISTS escalation_events (
      id SERIAL PRIMARY KEY,
      session_id INTEGER REFERENCES chat_sessions(id) ON DELETE CASCADE,
      reason TEXT,
      metadata JSONB,
      created_at TIMESTAMP DEFAULT NOW()
    )
    `,
    `
    CREATE TABLE IF NOT EXISTS knowledge_base_articles (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      tags TEXT[] NULL,
      is_active BOOLEAN DEFAULT true,
      created_at TIMESTAMP DEFAULT NOW(),
      updated_at TIMESTAMP DEFAULT NOW()
    )
    `,
    `
    CREATE TABLE IF NOT EXISTS company_settings (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL UNIQUE REFERENCES companies(id) ON DELETE CASCADE,
      support_email TEXT,
      support_phone TEXT,
      widget_theme_color TEXT DEFAULT '#3B82F6',
      widget_position TEXT DEFAULT 'bottom-right',
      widget_welcome_title TEXT DEFAULT 'AI Support',
      widget_welcome_message TEXT DEFAULT 'How can we help you today?',
      max_active_chats_per_agent INTEGER NOT NULL DEFAULT 5,
      max_pending_escalations_per_agent INTEGER NOT NULL DEFAULT 5,
      created_at TIMESTAMP DEFAULT NOW(),
      updated_at TIMESTAMP DEFAULT NOW()
    )
    `,
    `
    CREATE TABLE IF NOT EXISTS company_configurations (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL UNIQUE REFERENCES companies(id) ON DELETE CASCADE,
      max_active_chats_per_agent INTEGER NOT NULL DEFAULT 5,
      max_pending_escalations_per_agent INTEGER NOT NULL DEFAULT 5,
      routing_strategy TEXT NOT NULL DEFAULT 'round_robin',
      escalation_rules JSONB NOT NULL DEFAULT '{}'::jsonb,
      updated_at TIMESTAMP DEFAULT NOW(),
      created_at TIMESTAMP DEFAULT NOW()
    )
    `,
    `
    CREATE TABLE IF NOT EXISTS audit_log (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      actor_agent_id INTEGER NULL REFERENCES agents(id) ON DELETE SET NULL,
      action TEXT NOT NULL,
      resource_type TEXT NOT NULL,
      resource_id TEXT,
      old_value JSONB,
      new_value JSONB,
      ip_address TEXT,
      created_at TIMESTAMP DEFAULT NOW()
    )
    `,
    `
    CREATE TABLE IF NOT EXISTS chat_reviews (
      id SERIAL PRIMARY KEY,
      session_id INTEGER NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
      company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      assigned_agent_id INTEGER NULL REFERENCES agents(id),
      overall_score INTEGER NOT NULL CHECK (overall_score BETWEEN 1 AND 10),
      recommend_score INTEGER NULL CHECK (recommend_score BETWEEN 1 AND 10),
      helpfulness_score INTEGER NOT NULL CHECK (helpfulness_score BETWEEN 1 AND 10),
      clarity_score INTEGER NOT NULL CHECK (clarity_score BETWEEN 1 AND 10),
      resolution_score INTEGER NOT NULL CHECK (resolution_score BETWEEN 1 AND 10),
      written_feedback TEXT,
      created_at TIMESTAMP DEFAULT NOW()
    )
    `,
    `
    CREATE TABLE IF NOT EXISTS company_roles (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      role_key TEXT NOT NULL,
      role_name TEXT NOT NULL,
      description TEXT,
      reports_to_role_id INTEGER NULL REFERENCES company_roles(id) ON DELETE SET NULL,
      is_system BOOLEAN NOT NULL DEFAULT false,
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_at TIMESTAMP DEFAULT NOW(),
      updated_at TIMESTAMP DEFAULT NOW(),
      UNIQUE(company_id, role_key),
      UNIQUE(company_id, role_name)
    )
    `,
    `
    CREATE TABLE IF NOT EXISTS role_permissions (
      role_id INTEGER NOT NULL REFERENCES company_roles(id) ON DELETE CASCADE,
      permission_key TEXT NOT NULL,
      is_allowed BOOLEAN NOT NULL DEFAULT true,
      created_at TIMESTAMP DEFAULT NOW(),
      PRIMARY KEY (role_id, permission_key)
    )
    `,
    `
    CREATE TABLE IF NOT EXISTS role_management_relationships (
      role_id INTEGER NOT NULL REFERENCES company_roles(id) ON DELETE CASCADE,
      manageable_role_id INTEGER NOT NULL REFERENCES company_roles(id) ON DELETE CASCADE,
      created_at TIMESTAMP DEFAULT NOW(),
      PRIMARY KEY (role_id, manageable_role_id)
    )
    `,
    `
    CREATE TABLE IF NOT EXISTS teams (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      created_at TIMESTAMP DEFAULT NOW(),
      updated_at TIMESTAMP DEFAULT NOW(),
      UNIQUE(company_id, name)
    )
    `,
    `
    CREATE TABLE IF NOT EXISTS company_hierarchy_nodes (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      parent_id INTEGER NULL REFERENCES company_hierarchy_nodes(id) ON DELETE CASCADE,
      node_type TEXT NOT NULL DEFAULT 'team',
      name TEXT NOT NULL,
      display_label TEXT,
      leader_agent_id INTEGER NULL REFERENCES agents(id) ON DELETE SET NULL,
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_at TIMESTAMP DEFAULT NOW(),
      updated_at TIMESTAMP DEFAULT NOW(),
      UNIQUE(company_id, parent_id, node_type, name)
    )
    `,
    `
    CREATE TABLE IF NOT EXISTS company_role_definitions (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      role_key TEXT NOT NULL,
      display_name TEXT NOT NULL,
      level_rank INTEGER NOT NULL,
      can_access_admin_workspace BOOLEAN NOT NULL DEFAULT false,
      permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
      manages_roles TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
      is_system BOOLEAN NOT NULL DEFAULT false,
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_at TIMESTAMP DEFAULT NOW(),
      updated_at TIMESTAMP DEFAULT NOW(),
      UNIQUE(company_id, role_key)
    )
    `,
    `ALTER TABLE chat_sessions ADD COLUMN IF NOT EXISTS assigned_agent_id INT`,
    `ALTER TABLE chat_sessions ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT NOW()`,
    `ALTER TABLE agents ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'agent'`,
    `ALTER TABLE agents ADD COLUMN IF NOT EXISTS team_name TEXT`,
    `ALTER TABLE agents ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true`,
    `ALTER TABLE agents ADD COLUMN IF NOT EXISTS role_id INTEGER NULL REFERENCES company_roles(id) ON DELETE SET NULL`,
    `ALTER TABLE agents ADD COLUMN IF NOT EXISTS team_id INTEGER NULL REFERENCES teams(id) ON DELETE SET NULL`,
    `ALTER TABLE agents ADD COLUMN IF NOT EXISTS ops_id INTEGER NULL REFERENCES agents(id) ON DELETE SET NULL`,
    `ALTER TABLE agents ADD COLUMN IF NOT EXISTS manager_id INTEGER NULL REFERENCES agents(id) ON DELETE SET NULL`,
    `ALTER TABLE agents DROP CONSTRAINT IF EXISTS agents_role_check`,
    `ALTER TABLE agents ADD CONSTRAINT agents_role_check CHECK (role ~ '^[a-z][a-z0-9_]{1,63}$')`,
    `ALTER TABLE company_settings ADD COLUMN IF NOT EXISTS routing_strategy TEXT NOT NULL DEFAULT 'round_robin'`,
    `ALTER TABLE company_settings ADD COLUMN IF NOT EXISTS escalation_rules JSONB NOT NULL DEFAULT '{}'::jsonb`,
    `ALTER TABLE company_settings ADD COLUMN IF NOT EXISTS max_pending_escalations_per_agent INTEGER NOT NULL DEFAULT 5`,
    `ALTER TABLE company_configurations ADD COLUMN IF NOT EXISTS max_pending_escalations_per_agent INTEGER NOT NULL DEFAULT 5`,
    `ALTER TABLE chat_reviews ADD COLUMN IF NOT EXISTS recommend_score INTEGER`,
    `ALTER TABLE chat_reviews DROP CONSTRAINT IF EXISTS chat_reviews_recommend_score_check`,
    `ALTER TABLE chat_reviews ADD CONSTRAINT chat_reviews_recommend_score_check CHECK (recommend_score IS NULL OR recommend_score BETWEEN 1 AND 10)`,
    // Phase 2-3 Step 10: 5-question survey model
    `ALTER TABLE chat_reviews ADD COLUMN IF NOT EXISTS satisfaction_score INTEGER CHECK (satisfaction_score IS NULL OR satisfaction_score BETWEEN 1 AND 10)`,
    `ALTER TABLE chat_reviews ADD COLUMN IF NOT EXISTS attribute_help_score INTEGER CHECK (attribute_help_score IS NULL OR attribute_help_score BETWEEN 1 AND 10)`,
    `ALTER TABLE chat_reviews ADD COLUMN IF NOT EXISTS attribute_understood_score INTEGER CHECK (attribute_understood_score IS NULL OR attribute_understood_score BETWEEN 1 AND 10)`,
    `ALTER TABLE chat_reviews ADD COLUMN IF NOT EXISTS attribute_next_step_score INTEGER CHECK (attribute_next_step_score IS NULL OR attribute_next_step_score BETWEEN 1 AND 10)`,
    `
    CREATE INDEX IF NOT EXISTS idx_chat_sessions_company_status 
      ON chat_sessions(company_id, status)
    `,
    `
    CREATE INDEX IF NOT EXISTS idx_chat_sessions_company_updated_at 
      ON chat_sessions(company_id, updated_at DESC)
    `,
    `
    CREATE INDEX IF NOT EXISTS idx_chat_reviews_company_agent_created_at
      ON chat_reviews(company_id, assigned_agent_id, created_at DESC)
    `,
    `
    CREATE INDEX IF NOT EXISTS idx_chat_reviews_session_id
      ON chat_reviews(session_id)
    `,
    `
    CREATE INDEX IF NOT EXISTS idx_agents_company_role
      ON agents(company_id, role)
    `,
    `
    CREATE INDEX IF NOT EXISTS idx_agents_company_team_active
      ON agents(company_id, team_name, is_active)
    `,
    `
    CREATE INDEX IF NOT EXISTS idx_audit_log_company_created_at
      ON audit_log(company_id, created_at DESC)
    `,
    `
    CREATE INDEX IF NOT EXISTS idx_company_roles_company_active
      ON company_roles(company_id, is_active)
    `,
    `
    CREATE INDEX IF NOT EXISTS idx_role_permissions_role
      ON role_permissions(role_id)
    `,
    `
    CREATE INDEX IF NOT EXISTS idx_role_management_relationships_role
      ON role_management_relationships(role_id)
    `,
    `
    CREATE INDEX IF NOT EXISTS idx_agents_company_role_id
      ON agents(company_id, role_id)
    `,
    `
    CREATE INDEX IF NOT EXISTS idx_agents_hierarchy_refs
      ON agents(company_id, team_id, ops_id, manager_id)
    `,
    `
    CREATE INDEX IF NOT EXISTS idx_company_role_definitions_company_rank
      ON company_role_definitions(company_id, level_rank ASC)
    `,
    `
    INSERT INTO company_configurations (company_id, max_active_chats_per_agent, max_pending_escalations_per_agent, routing_strategy, escalation_rules)
    SELECT c.id, 5, 5, 'round_robin', '{}'::jsonb
    FROM companies c
    ON CONFLICT (company_id) DO NOTHING
    `,
    `
    INSERT INTO company_hierarchy_nodes (company_id, parent_id, node_type, name, display_label, is_active)
    SELECT c.id, NULL, 'operation', 'Operations', 'Operation', true
    FROM companies c
    LEFT JOIN company_hierarchy_nodes n
      ON n.company_id = c.id
     AND n.parent_id IS NULL
     AND n.node_type = 'operation'
     AND n.name = 'Operations'
    WHERE n.id IS NULL
    ON CONFLICT (company_id, parent_id, node_type, name) DO NOTHING
    `,
    `
    INSERT INTO company_hierarchy_nodes (company_id, parent_id, node_type, name, display_label, is_active)
    SELECT t.company_id, op.id, 'team', t.name, 'Team', true
    FROM teams t
    JOIN companies c ON c.id = t.company_id
    JOIN company_hierarchy_nodes op
      ON op.company_id = t.company_id
     AND op.parent_id IS NULL
     AND op.node_type = 'operation'
     AND op.name = 'Operations'
    LEFT JOIN company_hierarchy_nodes existing
      ON existing.company_id = t.company_id
     AND existing.parent_id = op.id
     AND existing.node_type = 'team'
     AND existing.name = t.name
    WHERE existing.id IS NULL
    ON CONFLICT (company_id, parent_id, node_type, name) DO NOTHING
    `,
    `
    INSERT INTO company_roles (company_id, role_key, role_name, description, is_system, is_active)
    SELECT c.id, d.role_key, d.role_name, d.description, true, true
    FROM companies c
    CROSS JOIN (
      VALUES
        ('company_admin', 'Company Admin', 'Top-level company authority.'),
        ('manager', 'Manager', 'Operational leadership across teams.'),
        ('ops', 'Operations', 'Operations-level supervision.'),
        ('team_leader', 'Team Leader', 'Team-level supervision.'),
        ('agent', 'Agent', 'Frontline support agent.')
    ) AS d(role_key, role_name, description)
    ON CONFLICT (company_id, role_key) DO NOTHING
    `,
    `
    UPDATE company_roles r
    SET reports_to_role_id = parent.id,
        updated_at = NOW()
    FROM company_roles parent
    WHERE r.company_id = parent.company_id
      AND (
        (r.role_key = 'manager' AND parent.role_key = 'company_admin') OR
        (r.role_key = 'ops' AND parent.role_key = 'manager') OR
        (r.role_key = 'team_leader' AND parent.role_key = 'ops') OR
        (r.role_key = 'agent' AND parent.role_key = 'team_leader')
      )
      AND r.reports_to_role_id IS NULL
    `,
    `
    INSERT INTO role_management_relationships (role_id, manageable_role_id)
    SELECT actor.id, target.id
    FROM company_roles actor
    JOIN company_roles target ON target.company_id = actor.company_id
    WHERE (
      (actor.role_key = 'company_admin' AND target.role_key IN ('company_admin','manager','ops','team_leader','agent')) OR
      (actor.role_key = 'manager' AND target.role_key IN ('ops','team_leader','agent')) OR
      (actor.role_key = 'ops' AND target.role_key IN ('team_leader','agent')) OR
      (actor.role_key = 'team_leader' AND target.role_key IN ('agent'))
    )
    ON CONFLICT (role_id, manageable_role_id) DO NOTHING
    `,
    `
    INSERT INTO role_permissions (role_id, permission_key, is_allowed)
    SELECT r.id, p.permission_key, true
    FROM company_roles r
    JOIN (
      VALUES
        ('company_admin','can_access_admin_workspace'),
        ('company_admin','can_manage_roles'),
        ('company_admin','can_manage_agents'),
        ('company_admin','can_manage_company_settings'),
        ('company_admin','can_view_all_conversations'),
        ('company_admin','can_view_analytics'),
        ('company_admin','can_assign_conversations'),
        ('company_admin','can_takeover_conversations'),
        ('company_admin','can_view_training_chats'),
        ('company_admin','can_participate_training'),
        ('manager','can_access_admin_workspace'),
        ('manager','can_manage_agents'),
        ('manager','can_view_all_conversations'),
        ('manager','can_view_analytics'),
        ('manager','can_assign_conversations'),
        ('manager','can_takeover_conversations'),
        ('ops','can_access_admin_workspace'),
        ('ops','can_manage_agents'),
        ('ops','can_view_team_conversations'),
        ('ops','can_view_analytics'),
        ('ops','can_assign_conversations'),
        ('team_leader','can_access_admin_workspace'),
        ('team_leader','can_view_team_conversations'),
        ('team_leader','can_assign_conversations'),
        ('team_leader','can_takeover_conversations'),
        ('agent','can_takeover_conversations')
    ) AS p(role_key, permission_key) ON p.role_key = r.role_key
    ON CONFLICT (role_id, permission_key) DO NOTHING
    `,
    `
    UPDATE agents a
    SET role_id = r.id
    FROM company_roles r
    WHERE r.company_id = a.company_id
      AND LOWER(r.role_key) = LOWER(a.role)
      AND a.role_id IS NULL
    `,
    `
    INSERT INTO company_role_definitions
      (company_id, role_key, display_name, level_rank, can_access_admin_workspace, permissions, manages_roles, is_system, is_active)
    SELECT
      c.id,
      defaults.role_key,
      defaults.display_name,
      defaults.level_rank,
      defaults.can_access_admin_workspace,
      defaults.permissions::jsonb,
      defaults.manages_roles,
      true,
      true
    FROM companies c
    CROSS JOIN (
      VALUES
        ('company_admin', 'Company Admin', 100, true, '{"company":{"admin":true},"roles":{"edit":true},"users":{"assign":true}}', ARRAY['company_admin','manager','ops','team_leader','agent']::TEXT[]),
        ('manager', 'Manager', 80, true, '{"operations":{"manage":true},"reports":{"company":true}}', ARRAY['ops','team_leader','agent']::TEXT[]),
        ('ops', 'Operations', 60, true, '{"operations":{"queue_visibility":true},"reports":{"operations":true}}', ARRAY['team_leader','agent']::TEXT[]),
        ('team_leader', 'Team Leader', 40, true, '{"team":{"manage":true},"reviews":{"team":true}}', ARRAY['agent']::TEXT[]),
        ('agent', 'Agent', 20, false, '{"chats":{"handle":true}}', ARRAY[]::TEXT[])
    ) AS defaults(role_key, display_name, level_rank, can_access_admin_workspace, permissions, manages_roles)
    ON CONFLICT (company_id, role_key) DO NOTHING
    `,
  ];

  for (const q of queries) {
    await pool.query(q);
  }
}

module.exports = { pool, query, initTables };
