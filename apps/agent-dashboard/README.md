Agent Dashboard (Step 9)

Run locally:

```powershell
cd apps/agent-dashboard
npm install
npx vite
```

The dev server will start on http://localhost:5173 (check terminal output for actual port if busy; use `--port XXXX` to override).

Env:
- VITE_API_BASE_URL (default http://localhost:3000)
- For demo login, paste a companyKey into the login form (or set in localStorage)

Notes:
- Minimal MVP UI. Uses HTTP POST for sending messages by default; WS optional.
- KB admin calls existing KB CRUD endpoints.
- To start independently from workspace scripts, use `npx vite` directly from apps/agent-dashboard folder.
