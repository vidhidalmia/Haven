# Architecture and API

## Application structure

| File | Responsibility |
| --- | --- |
| `Haven.html` | Serves the account screens and journey dashboard. Inline JavaScript manages the check-in simulation and calls the API on the same origin. |
| `Server.js` | Serves the HTML and JSON endpoints, verifies passwords, manages sessions, and writes to SQLite. |
| `test/server.test.js` | Exercises the running service over HTTP with an isolated database. |

SQLite stores each user’s profile, contacts, and preferences as JSON in the `users` table alongside their email, password salt, and scrypt hash. The `sessions` table stores hashed session tokens, associated emails, and expiration times. The browser sends its session token in an HTTP-only, SameSite=Strict cookie. Sessions expire after seven days. Logout deletes the current session.

The journey timeline, check-in countdown, safety score, and responder state live in the current browser page. A reload clears the simulation. The map embed and directions link send the selected place or route to Google Maps. Recenter uses browser geolocation only when enabled in the account and permitted by the browser. The notifications preference is saved, but the demo does not deliver push notifications.

## Runtime configuration

Set variables in the server process environment before running `npm start`.

| Variable | Default | Purpose |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | Address the HTTP server binds to. |
| `PORT` | `3001` | HTTP port. Use `0` for an OS-assigned port, shown in the startup log. |
| `HAVEN_DB` | `haven.sqlite` beside `Server.js` | SQLite database path. The parent directory must exist and be writable. |
| `COOKIE_SECURE` | Unset | Set to `1` to set the Secure cookie flag when serving over HTTPS. |

Server-assisted calls are optional. They require `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`, `CALL_OWNER_EMAIL` (the normalized account email), and `CALL_ALLOWED_NUMBERS` (a comma-separated list of international numbers matching `+<country code><number>`). The server restricts calls to that account and list, with a one-minute cooldown per number. A queued response reports provider acceptance. If the API request fails, the UI attempts to open the device dialer. Use only consented test numbers when exercising a real call.

## HTTP endpoints

POST bodies must be JSON objects with `Content-Type: application/json` and a maximum size of 8 KiB. All successful API responses use HTTP 200 and return JSON. A profile includes `email`, `name`, `phone`, `locationEnabled`, `notificationsEnabled`, and `contacts` once the contact list has been saved.

| Method and route | Request | Success response |
| --- | --- | --- |
| `GET /` or `GET /Haven.html` | None | Dashboard HTML |
| `GET /health` | None | `{"ok":true}` |
| `GET /api/session` | Session cookie if signed in | Profile or `null` |
| `POST /api/signup` | `email`, `name`, `password` (at least 8 characters), plus optional `phone`, `locationEnabled`, and `notificationsEnabled` | Profile and session cookie |
| `POST /api/login` | `email`, `password` | Profile and session cookie |
| `POST /api/logout` | `{}` | `{"ok":true}` and a cookie expiry header |
| `POST /api/contacts/add` | `name`, `phone` | Updated contact array |
| `POST /api/contacts/remove` | Contact `id` | Updated contact array |
| `POST /api/preferences` | Boolean `locationEnabled`, `notificationsEnabled`, or both | Updated profile |
| `POST /call` | `to` in international format | `{"status":"queued"}` |

Contact, preference, and call endpoints require a signed-in session. Errors are returned as `{"error":"message"}` with an HTTP status. Common examples include 400 for invalid input, 401 for failed authentication, 409 for duplicate signup, and 503 when server-assisted calls are disabled.
