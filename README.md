# AI Helpdesk Platform

A full-stack AI customer support and agent operations platform built as a monorepo. It includes an Express API, a React admin dashboard, and an embeddable support widget for customer-facing chat.

## Overview

This project showcases a multi-tenant helpdesk system with:

- AI-powered customer support chat using a company-scoped knowledge base
- Real-time customer-to-agent messaging over WebSockets
- Tenant-aware access controls via company keys and IDs
- Agent dashboard for inbox, reviews, KB management, and status actions
- Admin workspace for roles, permissions, team management, and settings
- Embeddable widget for frontend support integration

## Architecture

- API: Express server in `apps/api`
- Dashboard: React + Vite app in `apps/agent-dashboard`
- Widget: embeddable client in `packages/widget`
- Data layer: PostgreSQL via `pg` with schema initialization in `apps/api/src/db.js`

## Prerequisites

- Node.js 18+
- PostgreSQL 14+
- npm

## Local setup

1. Create a local environment file from the template:

   ```bash
   cp .env.example .env
   ```

2. Update `.env` with your local PostgreSQL connection values.

3. Install dependencies at the repo root:

   ```bash
   npm install
   ```

4. Initialize the database schema:

   ```bash
   npm --workspace apps/api run db:init
   ```

5. Start the API server:

   ```bash
   npm --workspace apps/api run start
   ```

6. Start the dashboard in a second terminal:

   ```bash
   npm --workspace apps/agent-dashboard run dev
   ```

7. Open the dashboard at `http://localhost:5173`.

## Environment configuration

The repository includes a safe example file at `.env.example`.

Example values:

```env
DATABASE_URL=postgresql://user:password@localhost:5432/ai_helpdesk
PORT=3000
NODE_ENV=development
API_BASE_URL=http://localhost:3000
JWT_SECRET=change-me-in-production
```

> Keep `.env` local only. Never commit secrets or production credentials to version control.

## Workspace scripts

From the repository root:

```bash
npm --workspace apps/api run start
npm --workspace apps/agent-dashboard run dev
```

## Key directories

- `apps/api/src` — server, database schema, and AI logic
- `apps/agent-dashboard/src` — React admin dashboard
- `packages/widget` — embeddable support widget

## Notes

- The application is designed for a local development or deployment environment with a real PostgreSQL database.
- The widget requires a valid company key for tenant access.
- This project is intended as a portfolio and engineering demonstration, not as a production-ready SaaS deployment out of the box.

## License

MIT
