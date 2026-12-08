# Job Search Command Center

A local, single-user dashboard that reads your Gmail (read-only), uses AI (Gemini or Claude) to classify job-search emails, groups them into application records, and shows stats, interviews, important emails, follow-ups, analytics and an AI assistant.

**[Live demo →](https://gopichandreddy007.github.io/gmail-job-tracker/)** (runs in your browser on made-up sample data; read-only, no Gmail connection)

![Dashboard](docs/screenshots/dashboard.png)

<details>
<summary>More screenshots (all from the built-in demo data)</summary>

| | |
|---|---|
| ![Applications](docs/screenshots/applications.png) | ![Application detail](docs/screenshots/application-detail.png) |
| ![Interviews](docs/screenshots/interviews.png) | ![Important emails](docs/screenshots/important-emails.png) |
| ![Follow-ups](docs/screenshots/follow-ups.png) | ![Analytics](docs/screenshots/analytics.png) |
| ![Dark mode](docs/screenshots/dashboard-dark.png) | ![Mobile](docs/screenshots/mobile.png) |

</details>

**Features**

- Classifies each email into 14 categories (submitted, under review, assessment, interview, rejection, offer, …) and extracts company, job title, recruiter, dates, meeting links and action items.
- Groups emails into one record per application; marks AI-inferred vs. confirmed data and sends low-confidence results to a *Needs Review* queue.
- Manual edits, notes and corrections that survive re-syncs.
- Interview calendar, important-email inbox, follow-up reminders with drafted (never sent) messages, analytics with date filters.
- All data stays on your machine in a local SQLite file.

- **Backend:** Node 22+ / Express, SQLite (`node:sqlite`, stored in `data/tracker.db`)
- **Gmail:** Google OAuth 2.0, `gmail.readonly` scope only. The app never sends, deletes, labels or modifies email.
- **AI:** Google Gemini (newest Gemini Flash by default) or Anthropic Claude, chosen in Settings. Without a key it falls back to keyword rules.
- **Frontend:** React + Vite + Recharts, light/dark theme, responsive.

## 1. Install

```powershell
npm install
copy .env.example .env   # already done if .env exists
```

## 2. Create Google OAuth credentials (about 5 minutes)

1. Open <https://console.cloud.google.com/>, create (or pick) a project.
2. **APIs & Services → Library →** enable **Gmail API**.
3. **APIs & Services → OAuth consent screen:** choose *External*, fill in the app name and your email, add the scope `.../auth/gmail.readonly`, and add your Gmail address under **Test users**. (Leaving the app in *Testing* mode is fine for personal use. Google expires refresh tokens for apps in Testing mode after 7 days, so you may need to reconnect weekly unless you publish the app.)
4. **Credentials → Create credentials → OAuth client ID →** type **Web application**.
   Authorized redirect URI: `http://localhost:3001/auth/google/callback`
5. Paste the client ID and secret into the app under **Settings → Gmail** (it shows the redirect URI with a copy button), or put them in `.env`:

```
GOOGLE_CLIENT_ID=....apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=....
```

## 3. AI key (Gemini or Claude)

Recommended: get a free Gemini API key at <https://aistudio.google.com/apikey> and paste it under **Settings → AI classification** (or set `GEMINI_API_KEY` in `.env`). The app picks the newest Gemini Flash model your key can use; you can override it in Settings. On Google's free tier, prompts may be used by Google to improve its products, and there are per-minute request limits; a paid Gemini key avoids both.

Claude also works: paste an API key from platform.claude.com (a Claude Pro plan does not include API access). After adding a key, use **Re-classify rule-based emails with AI** to upgrade emails sorted while AI was off.

## 4. Run

Development (hot reload, UI on http://localhost:5173):

```powershell
npm run dev
```

Production-style (single server on http://localhost:3001):

```powershell
npm run build
```

```powershell
npm start
```

Open the app → **Settings → Connect Gmail**. The first sync scans the last 180 days (configurable). After that it syncs every 15 minutes while the server runs, and the **Refresh** button syncs on demand. Want to look around first? **Settings → Load demo data**.

## How it works

| Step | What happens |
|---|---|
| Search | Gmail search with job keywords (application, interview, recruiter, ATS names…), excluding Sent/Drafts and optionally Promotions. Incremental syncs use `after:` the last sync. |
| Filter | Obvious bulk mail (job alerts, digests with unsubscribe headers) is dropped before reaching the model. |
| Classify | The AI (Gemini or Claude) reads each email and returns structured output: category (14 types + not job-related), confidence, company, role, recruiter, dates, interview time, meeting link, action items, deadline. Bodies over 20,000 characters are trimmed before sending. |
| Needs Review | Confidence below 60% → *Needs Review*. These aren't counted toward applications until you confirm or correct them. |
| Group | Same Gmail thread → same application. Otherwise company + normalized role, then company alone. Thread replies and follow-ups never create duplicates. Recruiter outreach creates a record marked *not applied*. |
| Status | Derived from the email history (forward progress only; rejection/offer terminal). A status you set manually sticks until you click *Use email status*. |
| Confirmed vs AI | Every value shows its source: **AI xx%**, **Rules**, or **Confirmed** (you entered or corrected it). |

### Privacy

- Data stays on your machine in `data/tracker.db`. Only job-related email bodies are stored; other emails keep metadata only.
- Job email text is sent to the AI provider you choose (Google Gemini or Anthropic Claude) for classification and assistant answers.
- OAuth tokens (and any credentials you paste in Settings) are stored in the local database. **Settings → Disconnect** revokes the Gmail tokens.
- If Google expires your sign-in, sync stops and the dashboard shows a **Reconnect** prompt.
- The server binds to `127.0.0.1` only.

## Project layout

```
server/
  index.js       Express routes (REST API + OAuth)
  google.js      OAuth client, token storage
  gmail.js       Gmail search/fetch/parse (read-only calls)
  ai.js          AI provider layer (Gemini / Claude)
  classifier.js  AI structured classification + keyword fallback
  tracker.js     grouping emails → applications, status derivation, interviews
  sync.js        sync pipeline + auto-sync timer
  queries.js     stats, lists, follow-ups, analytics
  assistant.js   AI Q&A over your tracker data
  demo.js        demo dataset
client/src/
  App.jsx, components.jsx, Assistant.jsx, ui.jsx, pages/*
```
