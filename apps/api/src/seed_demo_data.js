/**
 * seed_demo_data.js
 * Creates 3 demo companies each with 5 agents for mini-launch / home Wi-Fi testing.
 * Safe to run multiple times — uses INSERT ... ON CONFLICT DO NOTHING.
 *
 * Usage:
 *   node apps/api/src/seed_demo_data.js
 *
 * Prerequisites:
 *   - DATABASE_URL set in .env (or environment)
 *   - API server NOT running (or this script and server can share the pool)
 */

const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../../.env') });
const { pool, initTables } = require('./db');

const COMPANIES = [
  {
    name: 'TechCorp Support',
    api_key: 'techcorp_key_abc123',
    agents: [
      { name: 'Alice Chen',    email: 'alice@techcorp.example', role: 'company_admin', team_name: 'Operations' },
      { name: 'Bob Martinez',  email: 'bob@techcorp.example', role: 'manager', team_name: 'Operations' },
      { name: 'Omar Briggs',   email: 'omar@techcorp.example', role: 'ops', team_name: 'Operations' },
      { name: 'Clara Singh',   email: 'clara@techcorp.example', role: 'team_leader', team_name: 'Team Alpha' },
      { name: 'David Kim',     email: 'david@techcorp.example', role: 'agent', team_name: 'Team Alpha' },
      { name: 'Emma Wilson',   email: 'emma@techcorp.example', role: 'agent', team_name: 'Team Alpha' },
    ],
  },
  {
    name: 'ShopEasy Help',
    api_key: 'shopeasy_key_xyz789',
    agents: [
      { name: 'Frank Okafor',  email: 'frank@shopeasy.example', role: 'company_admin', team_name: 'Operations' },
      { name: 'Grace Liu',     email: 'grace@shopeasy.example', role: 'manager', team_name: 'Operations' },
      { name: 'Noah Price',    email: 'noah@shopeasy.example', role: 'ops', team_name: 'Operations' },
      { name: 'Henry Adams',   email: 'henry@shopeasy.example', role: 'team_leader', team_name: 'Team Beta' },
      { name: 'Isabel Torres', email: 'isabel@shopeasy.example', role: 'agent', team_name: 'Team Beta' },
      { name: 'James Patel',   email: 'james@shopeasy.example', role: 'agent', team_name: 'Team Beta' },
    ],
  },
  {
    name: 'FinFlow Solutions',
    api_key: 'finflow_key_def456',
    agents: [
      { name: 'Karen White',   email: 'karen@finflow.example', role: 'company_admin', team_name: 'Operations' },
      { name: 'Leo Brown',     email: 'leo@finflow.example', role: 'manager', team_name: 'Operations' },
      { name: 'Priya Desai',   email: 'priya@finflow.example', role: 'ops', team_name: 'Operations' },
      { name: 'Maya Johnson',  email: 'maya@finflow.example', role: 'team_leader', team_name: 'Team Gamma' },
      { name: 'Nathan Clarke', email: 'nathan@finflow.example', role: 'agent', team_name: 'Team Gamma' },
      { name: 'Olivia Scott',  email: 'olivia@finflow.example', role: 'agent', team_name: 'Team Gamma' },
    ],
  },
];

function normalizeRoleKey(role) {
  return String(role || '').trim().toLowerCase().replace(/[^a-z0-9_]/g, '_')
}

async function seed() {
  console.log('Initialising tables...');
  await initTables();
  console.log('Tables ready.\n');

  for (const company of COMPANIES) {
    // Upsert company (match on api_key)
    const companyRes = await pool.query(
      `INSERT INTO companies (name, api_key)
       VALUES ($1, $2)
       ON CONFLICT (api_key) DO UPDATE SET name = EXCLUDED.name
       RETURNING id, name, api_key`,
      [company.name, company.api_key]
    );
    const { id: companyId, name: companyName, api_key: companyKey } = companyRes.rows[0];

    console.log(`Company: "${companyName}"  ID: ${companyId}  Key: ${companyKey}`);

    for (const agent of company.agents) {
      const roleKey = normalizeRoleKey(agent.role || 'agent')
      const roleLookup = await pool.query(
        `SELECT id, role_key FROM company_roles WHERE company_id = $1 AND role_key = $2 LIMIT 1`,
        [companyId, roleKey]
      )
      const roleId = roleLookup.rows[0]?.id || null

      // Upsert agent (match on email for idempotency)
      const agentRes = await pool.query(
        `INSERT INTO agents (company_id, name, email, password_hash, role, role_id, team_name, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, $7, true)
         ON CONFLICT (email) DO UPDATE
           SET name = EXCLUDED.name, company_id = EXCLUDED.company_id, role = EXCLUDED.role, role_id = EXCLUDED.role_id, team_name = EXCLUDED.team_name, is_active = true
         RETURNING id, name, role, role_id, team_name`,
        [companyId, agent.name, agent.email, 'demo-no-password', roleKey, roleId, agent.team_name || null]
      );
      console.log(`  Agent: "${agentRes.rows[0].name}"  ID: ${agentRes.rows[0].id}  Role: ${agentRes.rows[0].role}  Team: ${agentRes.rows[0].team_name || '-'}  Login name: "${agent.name}"`);
    }
    console.log('');
  }

  console.log('=== SEED COMPLETE ===');
  console.log('');
  console.log('Dashboard login credentials (Company ID + Company Key + Agent Name):');
  console.log('');
  for (const company of COMPANIES) {
    // Re-query to get actual ID (for display)
    const r = await pool.query('SELECT id FROM companies WHERE api_key = $1', [company.api_key]);
    const id = r.rows[0]?.id ?? '?';
    console.log(`  ${company.name}`);
    console.log(`    Company ID  : ${id}`);
    console.log(`    Company Key : ${company.api_key}`);
    company.agents.forEach(a => console.log(`    Agent Name  : ${a.name} (${a.role}, ${a.team_name || 'No Team'})`));
    console.log('');
  }

  await pool.end();
}

seed().catch(err => {
  console.error('Seed failed:', err.message);
  process.exit(1);
});
