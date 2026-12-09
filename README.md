# Church Attendance Tracker (PWA)

Mobile-first, offline-capable attendance PWA built for a 50–100 person congregation at **\$0/month** using **SvelteKit 5 + Tailwind v4 + Cloudflare Workers + D1 SQLite + Durable Objects + Google Sheets API**.

See [project-spec.md](./project-spec.md) for the complete specification.

---

## Local Development (Already Ready)

```bash
npm install
npm run db:migrate:local
npm run db:seed:local
npm run build
npx wrangler dev --port 8787
```

Dev seed accounts (`church1234`):
- **Admin / Pastor:** `pastor@church.local`
- **Usher:** `hannah@church.local`

Run checks and tests:
```bash
npm run check
npm test
```

---

## \$0/Month Production Deployment Guide

### 1. Create Free Cloudflare D1 Database
1. Authenticate Wrangler once: `npx wrangler login`
2. Create the database:
   ```bash
   npx wrangler d1 create church-attendance-db
   ```
3. Copy the returned `database_id` into `wrangler.jsonc` under `d1_databases[0].database_id`.
4. Apply the schema to remote D1:
   ```bash
   npm run db:migrate:remote
   ```

### 2. Set Required & Optional Secrets (`\$0` Free Tiers)
Generate a random `BOOTSTRAP_SECRET` for creating your very first Admin account at `/setup`:
```bash
npx wrangler secret put BOOTSTRAP_SECRET
```

#### Optional A: Near-Realtime Google Sheets Mirror (\$0, No Billing Required)
1. In [Google Cloud Console](https://console.cloud.google.com/), create a free project (no credit card / billing needed).
2. Enable **Google Sheets API**.
3. Go to **IAM & Admin → Service Accounts → Create Service Account**, then create a JSON key (**Keys → Add Key → JSON**).
4. Create a blank Google Sheet and **Share** it (Editor) with the service account's `client_email`.
5. Set the 3 Wrangler secrets:
   ```bash
   npx wrangler secret put GOOGLE_SHEETS_SPREADSHEET_ID
   npx wrangler secret put GOOGLE_SERVICE_ACCOUNT_EMAIL
   npx wrangler secret put GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY
   ```
   *(Paste `private_key` from the JSON file — escaped `\n` or literal newlines are both handled automatically.)*
6. Open **Reports → Sync Now** in the app to populate `Attendance Matrix`, `Service Summary`, and `Directory`.

#### Optional B: Sign in with Google (\$0, Up to 100 Volunteers on `*.workers.dev`)
1. In the same Google Cloud project, open **APIs & Services → OAuth consent screen**:
   - Choose **External**, keep it in **Testing** mode, and add your volunteers' Gmail addresses under **Test users** (up to 100 free users).
2. Under **Credentials → Create Credentials → OAuth client ID (Web application)**:
   - Add Authorized redirect URI: `https://<your-worker>.workers.dev/api/auth/google/callback`
3. Set the secrets:
   ```bash
   npx wrangler secret put GOOGLE_CLIENT_ID
   npx wrangler secret put GOOGLE_CLIENT_SECRET
   ```
4. Add each volunteer's Gmail in **People → Team → Allowlist Google Sign-In Email**. (Anyone without a Google account can always use a 1-tap **Invite Link + Password**.)

### 3. Deploy to `*.workers.dev`
```bash
npm run deploy
```
Then visit `https://<your-worker>.workers.dev/setup` to create your first Admin account using your `BOOTSTRAP_SECRET`.
