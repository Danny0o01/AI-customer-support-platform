AI Helpdesk Embeddable Widget (Step 10)

Usage

- Include the built script in any page:

```html
<script src="https://your-domain.com/packages/widget/dist/widget.js"></script>
<script>
  HelpdeskWidget.init({ companyKey: 'your-company-key' });
</script>
```

- Or with custom config:

```html
<script src="https://your-domain.com/packages/widget/dist/widget.js"></script>
<script>
  HelpdeskWidget.init({
    companyKey: 'your-company-key',
    apiBaseUrl: 'https://api.your-domain.com',
    wsBaseUrl: 'wss://api.your-domain.com',
    wsPath: '/ws',
    position: 'bottom-left',
    themeColor: '#FF5733'
  });
</script>
```

Config Options:
- `companyKey`: Required, your tenant key.
- `apiBaseUrl`: API base URL (default: current origin).
- `wsBaseUrl`: WebSocket base URL (default: derived from current location).
- `wsPath`: WebSocket path (default: '/ws').
- `position`: 'bottom-right' or 'bottom-left' (default: 'bottom-right').
- `themeColor`: Hex color for theme (default: '#3B82F6').

Demo

- Start the API server on port 3000:
  ```
  cd apps/api
  npm install
  npm start
  ```
- In another terminal, serve the repo root on port 8080:
  ```
  cd /path/to/repo
  npx http-server -c-1 -p 8080 .
  ```
- Open http://localhost:8080/packages/widget/demo.html in your browser.
- (Optional) Customize API and WebSocket URLs in the demo form for LAN/mobile testing.

### Mobile / LAN Testing

To test the widget on a phone or different machine on your LAN:

1. Find your machine IP:
   ```bash
   # macOS/Linux
   ifconfig | grep "inet "
   # Windows
   ipconfig | findstr "IPv4"
   ```
   Example: `192.168.0.45`

2. On demo page, update the form:
   - **API Base URL:** `http://192.168.0.45:3000`
   - **WebSocket Base URL:** `ws://192.168.0.45:3000`
  - Keep **Company Key:** `test_key_123`

3. From phone/device, visit: `http://192.168.0.45:8080/packages/widget/demo.html`

4. Verify in DevTools (F12 → Network) that requests go to your machine IP, not localhost.

**Note:** LAN testing only works on the same network. For remote testing, deploy to a public server.

Notes
- `companyKey` is not secret and must be provided. The widget will not run without it.
- The widget uses the app's `/api` endpoints and attempts to connect to a WebSocket at the same origin.
