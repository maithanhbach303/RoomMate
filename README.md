# RoomMate — Supabase edition

MVP full-stack: React + Vite + Tailwind CSS + Express + Supabase PostgreSQL.
Backend keeps the existing REST API and uses a server-only Supabase service-role key. The browser never receives that key.

## Requirements
- Node.js 20+
- npm 10+
- A Supabase project

## 1. Create and prepare Supabase
1. Create a project at https://supabase.com/dashboard.
2. Open **SQL Editor**, paste and run `supabase/schema.sql`.
3. Open **Project Settings → API** (or **Data API**) and copy:
   - Project URL → `SUPABASE_URL`
   - `service_role` key → `SUPABASE_SERVICE_ROLE_KEY`
4. Keep the service-role key secret. Never put it in `client/.env`, `VITE_*` variables, source control, or browser code.

## 2. Configure local environment
```bash
npm install
cp server/.env.example server/.env
```
Fill `server/.env`:
```env
PORT=4000
CLIENT_ORIGIN=http://localhost:5173
JWT_SECRET=use-a-long-random-secret-at-least-32-characters
SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVICE_ROLE_KEY
```
Generate a strong JWT secret, e.g. `openssl rand -base64 48`. Do not commit `server/.env`.

## 3. Run and verify
```bash
npm run dev
```
- Frontend: http://localhost:5173
- Backend: http://localhost:4000/api
- Health check: http://localhost:4000/api/health (should report `database: supabase`)

Register a new account in the UI. The account, profile, listings and messages are stored in Supabase PostgreSQL. Previous SQLite demo accounts/listings are not migrated automatically.

## 4. Deploy
### Backend (Render, Railway, Fly.io, etc.)
- Deploy the repository's root or server workspace using Node.js 20+.
- Install command: `npm install`
- Start command: `npm run start -w server` (or `npm start` from the server directory).
- Set `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `JWT_SECRET`, `CLIENT_ORIGIN` and `PORT` as platform environment variables.
- Set `CLIENT_ORIGIN` to the exact deployed frontend origin (no trailing slash; comma-separated origins are supported by the API).

### Frontend (Vercel, Netlify, etc.)
- Build command: `npm run build -w client`
- Output directory: `client/dist`
- Set build-time variable `VITE_API_URL=https://your-backend.example.com/api` (no trailing slash). The client defaults to `/api` for same-origin reverse-proxy deployments. Do not expose any Supabase service-role key.

## Data model
- `users`: RoomMate application accounts and bcrypt password hashes
- `profiles`: profile details, one-to-one with users
- `listings`: room/roommate posts
- `messages`: direct messages between users

## Security and production checklist
- Supabase service-role credentials exist only on the backend.
- RLS is enabled and no public policies are created; all data access goes through the trusted Express API.
- Add email verification/password reset, rate limiting, abuse reporting/moderation, upload storage policies, backups, monitoring and privacy/retention controls before public launch.
- This implementation retains custom JWT + bcrypt authentication for compatibility with the existing UI. For a larger production deployment, consider migrating identity to Supabase Auth and using per-user JWT/RLS policies.
