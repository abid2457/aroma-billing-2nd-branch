## Branch 2 (Chittoor) — Repository & Build Guidelines
- **Independence**: This repository is a standalone copy for **Branch 2 (Chittoor)**. Never link or push to Branch 1 (Vellore) GitHub repositories, Supabase projects, or Vercel projects.
- **Deployment Workflow**:
  1. Always validate builds locally before pushing: `npm run build` and `npx tsc --noEmit`.
  2. Configure all branch-specific values (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_BRANCH_NAME`, `VITE_STORE_*`) via environment variables in `.env` (local) and Vercel Project Settings (production).
- **TanStack Start & Vercel Build Settings**:
  - Keep `DANGEROUSLY_DEPLOY_VULNERABLE_TANSTACK_START_XSS: "1"` in `vercel.json` under `build.env` and `env`.
  - Maintain `@tanstack/react-start` and `@tanstack/react-router` on patched releases (>=1.168.42).
- **Timezone Conventions**:
  - All store operations, daily revenue, and reporting use **Indian Standard Time (IST / Asia/Kolkata, UTC+5:30)**. Always use `getISTDateBoundaries()` from `@/lib/types` for date boundaries.
