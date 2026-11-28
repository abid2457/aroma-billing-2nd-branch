# AromaHut Purchase Tracker — Branch 2 (Chittoor) Setup & Universal Deployment Guide

This workspace is a **clean, independent copy** of the AromaHut Purchase Tracker configured for **Branch 2 (Chittoor)**.
All Vellore branch links, GitHub/Vercel bindings, Branch 1 Supabase credentials, e-commerce leftovers, and sample data have been removed.

---

## 1. Create a New Supabase Project (Chittoor Branch)

1. Sign in to [supabase.com](https://supabase.com) (using your Branch 2 / universal email account).
2. Create a new project (e.g. `aromahut-chittoor-tracker`).
3. Open **SQL Editor -> New query**, paste the entire contents of `DATABASE_SETUP_BRANCH2.sql`, and click **Run**.
   - Creates all tables (`categories`, `products`, `product_variants`, `customers`, `purchases`, `purchase_items`, `purchase_payments`, `receipt_logs`, `purchase_edit_logs`, `settings`).
   - Sets up Row Level Security (RLS), `verify_admin_passcode` RPC (default passcode: `5121`), Realtime subscriptions, and the public `invoices` storage bucket.
   - Leaves **all data tables empty** for a fresh start.
4. Go to **Authentication -> Users -> Add user** and create the login email & password for the Chittoor shop staff/owner.

---

## 2. Configure Environment Variables (`.env`)

Copy your **Project URL** and **anon public key** from Supabase **Project Settings -> API**, and fill in Chittoor shop details in `.env`:

```env
VITE_SUPABASE_URL=https://your-chittoor-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-chittoor-anon-key

VITE_STORE_NAME=AromaHut Perfumes
VITE_BRANCH_NAME=Chittoor Branch
VITE_STORE_TAGLINE=Oudh and Perfumes
VITE_STORE_PHONE=+91 XXXXXXXXXX
VITE_STORE_GST=
VITE_STORE_ADDRESS_1=Shop Address Line 1
VITE_STORE_ADDRESS_2=Landmark / Street
VITE_STORE_ADDRESS_3=Area
VITE_STORE_ADDRESS_4=Chittoor - 517001

VITE_WHATSAPP_MODE=web
VITE_WA_API_TOKEN=
VITE_WA_PHONE_ID=
```

---

## 3. Run Locally

```bash
npm install
npx tsc --noEmit
npm run build
npm run dev
```

---

## 4. Universal Deployment (New GitHub & New Email / Vercel Account)

This folder currently has **no `.git` folder and no linked `.vercel/project.json`**, so it cannot touch Branch 1.

### Option A — Deploy via New GitHub Repo + Vercel Dashboard (Recommended)
1. Sign in to GitHub with your **new/universal email account** and create a brand-new repository (e.g., `aromahut-chittoor-tracker`).
2. Initialize git locally and push:
   ```bash
   git init -b main
   git config user.name "Your Name"
   git config user.email "your-new-email@example.com"
   git add .
   git commit -m "feat: initial Chittoor Branch 2 purchase tracker"
   git remote add origin https://github.com/<new-username>/<new-repo>.git
   git push -u origin main
   ```
3. Sign in to [vercel.com](https://vercel.com) under the **new email account** -> **Add New Project** -> import `<new-repo>`.
4. Add all `VITE_*` variables from `.env` in Vercel **Project Settings -> Environment Variables** (also keep `DANGEROUSLY_DEPLOY_VULNERABLE_TANSTACK_START_XSS=1` from `vercel.json`).
5. Deploy.

### Option B — Direct Deploy via Vercel CLI
Note: The local CLI is currently logged in as `webarakahtechabid-7040`. To deploy under another email account:
```bash
vercel logout
vercel login
vercel --prod
```
And add the `VITE_*` environment variables via `vercel env add` or the Vercel dashboard.
