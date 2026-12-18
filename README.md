# ULTRON — Personal AI Assistant

A futuristic, security-first personal AI assistant web application built with **Next.js (App Router)**, **TypeScript**, **Tailwind CSS**, **Google Gemini**, and **PostgreSQL** persistent memory.

---

## Architecture Highlights

- **Strict Server-Side Secrets:** `GEMINI_API_KEY`, `ULTRON_OPERATOR_PASSCODE`, `SESSION_SECRET`, `DATABASE_URL`, and future API secrets are read exclusively inside server-side API routes (`src/app/api/**`) and server modules (`src/lib/**`).
- **Single-User Encrypted Session Auth:** Operator login verifies `ULTRON_OPERATOR_PASSCODE` in constant time (never stored in any database), enforces IP-based sliding-window login rate limiting (`429` + `Retry-After`), and issues AES-256-GCM encrypted `HttpOnly`, `SameSite=Lax`, `Secure` (in production) session cookies with configurable expiration.
- **Persistent Long-Term Memory:**
  - **Production / Vercel:** PostgreSQL via `DATABASE_URL` (Neon, Supabase, Vercel Postgres, or self-hosted Postgres). Production fails safely (`503`) if `DATABASE_URL` or security secrets are missing.
  - **Local Development Only:** Automatic SQLite fallback (`node:sqlite` at `./data/ultron.sqlite`, gitignored) when `DATABASE_URL` is unset and `NODE_ENV !== "production"`.
  - **Approval & Secret Guard:** Gemini proposes memories via `propose_memory` tool calling; nothing saves until the operator clicks **Approve & Save**. Both the proposal layer and database endpoints reject passwords, API keys, JWTs, bearer tokens, and private keys.

---

## Installation & Setup

### 1. Install dependencies
```bash
npm install
```

### 2. Configure environment variables
Copy `.env.example` to `.env.local`:
```bash
cp .env.example .env.local
```

Required variables:
```env
GEMINI_API_KEY=your_gemini_api_key_here
GEMINI_MODEL=gemini-3.5-flash

ULTRON_OPERATOR_PASSCODE=choose_a_strong_passcode_min_8_chars
SESSION_SECRET=generate_a_64_char_random_hex_string
SESSION_TTL_SECONDS=43200
```

Generate a strong `SESSION_SECRET` with Node:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### 3. Database Setup (PostgreSQL in Production, SQLite in Local Dev)

#### Option A — Local Development (Zero Config SQLite Fallback)
Leave `DATABASE_URL` empty in `.env.local`. ULTRON will automatically store memories in `./data/ultron.sqlite` (persisting across local restarts).

#### Option B — PostgreSQL (Recommended for Staging & Required on Vercel)
1. Provision a PostgreSQL database (e.g., **Neon**, **Supabase**, or **Vercel Postgres**).
2. Add `DATABASE_URL` to `.env.local` (and to your **Vercel Project Environment Variables**):
   ```env
   DATABASE_URL=postgresql://user:password@host:5432/ultron?sslmode=require
   ```
3. Apply the SQL migration:
   ```bash
   npm run db:migrate
   ```
   *(The app also runs idempotent schema verification on cold start, and `npm run db:migrate` applies [db/migrations/001_init_memories.sql](db/migrations/001_init_memories.sql) explicitly.)*

### 4. Database Backups & Restore
- **JSON Export (works for both PostgreSQL and local SQLite):**
  ```bash
  npm run db:backup
  # or specify output file:
  node scripts/backup.mjs --out ./data/my-backup.json
  ```
- **Standard PostgreSQL Dump (`pg_dump`):**
  ```bash
  pg_dump "$DATABASE_URL" --table=memories --table=schema_migrations > ultron_backup.sql
  ```

### 5. Run Locally
```bash
npm run dev
```
Open [http://localhost:3000](http://localhost:3000) and authenticate with your `ULTRON_OPERATOR_PASSCODE`.

---

## Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start Next.js development server |
| `npm run build` | Build production bundle |
| `npm run typecheck` | Run TypeScript type checking (`tsc --noEmit`) |
| `npm run lint` | Run ESLint |
| `npm test` | Run Vitest integration & unit tests |
| `npm run db:migrate` | Apply database schema migrations (`001_init_memories.sql`) |
| `npm run db:backup` | Export stored memories to a timestamped JSON snapshot |
