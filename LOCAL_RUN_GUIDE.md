# Local Run and Recovery Guide

This project is a local development helpdesk app with:
- API on http://localhost:3000
- Dashboard on http://localhost:5173
- Widget demo on http://localhost:8080/packages/widget/demo.html
- PostgreSQL on localhost:5433

## Default seeded login

Use these values in the dashboard login form:

- Company ID: 1
- Company Key: techcorp_key_abc123
- Agent Name: Alice Chen

Other seeded demo companies are also available:

- TechCorp Support: Company ID 1, Key techcorp_key_abc123
- ShopEasy Help: Company ID 2, Key shopeasy_key_xyz789
- FinFlow Solutions: Company ID 3, Key finflow_key_def456

## Start PostgreSQL

Windows PowerShell:

```powershell
& 'C:\Program Files\PostgreSQL\17\bin\pg_ctl.exe' -D 'C:\Program Files\PostgreSQL\17\data' -l 'C:\Program Files\PostgreSQL\17\data\postgres.log' -w start
```

## Start the API

From the repo root:

```powershell
npm --workspace apps/api run start
```

Check the API:

```powershell
Invoke-WebRequest http://localhost:3000/health
```

Expected result:

```json
{"status":"ok"}
```

## Start the dashboard

From the repo root:

```powershell
cd apps/agent-dashboard
npx vite --host 0.0.0.0 --port 5173 --strictPort
```

Open:

```text
http://localhost:5173/
```

## Start the widget demo

From the repo root:

```powershell
cd ..
python -m http.server 8080
```

Open:

```text
http://localhost:8080/packages/widget/demo.html
```

## If you see “failed to login try again”

Try this in order:

1. Make sure PostgreSQL is running on port 5433
2. Make sure the API is running on port 3000
3. Make sure the dashboard is running on port 5173
4. Use the exact default values:
   - companyId = 1
   - companyKey = techcorp_key_abc123
   - agentName = Alice Chen
5. Clear the browser localStorage for the dashboard and reload the page:

```javascript
localStorage.clear();
window.location.reload();
```

6. If the app still fails, stop stale node/vite processes and restart the app cleanly.

## If you see “page cannot be found” or localhost refused to connect

This is usually caused by stale Vite or Node processes still holding the expected ports. Reset them with:

```powershell
Get-NetTCPConnection -State Listen | Where-Object { $_.LocalPort -in 3000,5173,5174,8080 } | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }
```

Then restart the services in this order:

1. PostgreSQL
2. API
3. Dashboard
4. Widget demo page

## Important workflow expectations

The intended product flow is:

1. Customer sends a message through the widget
2. AI tries to answer from the knowledge base
3. If the AI cannot help enough, the chat escalates
4. An agent takes over
5. The widget shows: “Alice has joined the chat.” using only the first name
6. Customer continues chatting with the human agent
7. Customer leaves a review at the end

## Widget refresh behavior

Normal page refresh should keep the current chat session alive in the browser session storage. The widget should only reset when the explicit Reload Widget button is used.

## Database recommendation

PostgreSQL is the correct database for this project and is already wired in. Switching away from it would add rework instead of reducing risk. The project is designed around multi-tenant helpdesk tables, role access control, chat sessions, and escalations.
