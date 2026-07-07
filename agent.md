# AGENT.md — Pronunciation Check

Reference doc for building, running, and deploying this project. Product name for
all user-facing copy, repo, README, and architecture doc: **Pronunciation Check**.

---

## 1. What this is

A stateless web app: user uploads (or records) 30–45s of English speech, gets an
overall pronunciation score plus word-level highlights (mispronunciation /
omission / insertion / unclear). No accounts, no database, no persisted audio.

Stack:
- Frontend: Next.js (App Router), client component for upload/record + client-side
  duration validation + in-browser re-encode to 16kHz mono WAV
- Backend: single Next.js API route (`/app/api/assess/route.ts`, Node runtime)
  that calls Azure AI Speech Pronunciation Assessment (unscripted mode)
- No DB, no object storage, no queue

---

## 2. Environment variables

```
AZURE_SPEECH_KEY=<Key 1 from the Speech resource>
AZURE_SPEECH_REGION=centralindia
```

Get these from: Azure Portal → your Speech resource ("for-demo") → Keys and Endpoint.
Region must be the short form (`centralindia`), not the display name ("Central India").

Local: put these in `.env.local` (gitignored — never commit this file).
Vercel: Project → Settings → Environment Variables → add both → redeploy.

If you regenerate the key at any point (recommended once, since it was shared in
plaintext during setup), update it in both `.env.local` and Vercel and redeploy.

---

## 3. Build & run locally

```bash
npm install
cp .env.example .env.local   # then fill in the two vars above
npm run dev                  # http://localhost:3000
```

Sanity build before deploying:

```bash
npm run build
```

Fix any type/lint errors before pushing — a broken build on Vercel wastes your
one shot if you're deploying close to the deadline.

---

## 4. Microphone / recording support

If you're adding in-browser recording (not just file upload) so a user can record
directly instead of uploading a file, you need:

**Browser permission**
- Use `navigator.mediaDevices.getUserMedia({ audio: true })` — this triggers the
  browser's native mic permission prompt. No extra config needed for this to work,
  but two things matter:
  1. **HTTPS only.** `getUserMedia` is blocked on plain HTTP except on `localhost`.
     Vercel gives you HTTPS by default, so this is fine in production — just don't
     test mic recording over a non-`localhost` HTTP tunnel.
  2. Wrap the call in try/catch and show a clear message if the user denies
     permission or no mic is available (`NotAllowedError`, `NotFoundError`).

**Recording implementation**
- Use `MediaRecorder` on the stream from `getUserMedia`, capture chunks, stop after
  45s automatically (hard cutoff — don't rely on the user to stop it), then run the
  same client-side WAV re-encode path you use for uploaded files so both paths
  converge on one format before hitting the API route.
- Show a visible timer/progress ring counting down from 45s so the user knows the
  cutoff is coming.

**Permissions policy header (optional but good practice)**
If embedding this anywhere via iframe later, or to be explicit, add to
`next.config.js`:

```js
async headers() {
  return [
    {
      source: '/(.*)',
      headers: [
        { key: 'Permissions-Policy', value: 'microphone=(self)' },
      ],
    },
  ];
}
```

This just declares the app itself is allowed to request mic access — it doesn't
change the user-facing prompt, which is always browser-native and cannot be
skipped or auto-granted (by design, for privacy).

---

## 5. Deploy to Vercel (agent-executable, straight to prod)

Written so an agent with shell + Vercel CLI access (e.g. Claude Code) can run
the full deploy end-to-end with no pause for human approval. The agent still
runs an automated functional check after deploying — not to ask permission,
but because a bare HTTP 200 doesn't prove the Azure integration actually works,
and reporting "done" on an untested deploy wastes the one shot on a real
submission.

**Prerequisites the agent must confirm before starting:**
- `AZURE_SPEECH_KEY` and `AZURE_SPEECH_REGION` are in `.env.local`
- Vercel CLI is installed and authenticated (`vercel login`, or `VERCEL_TOKEN` set)
- Local build passes — never deploy a build that hasn't been verified locally

**Steps:**

```bash
# 1. Install CLI if not present
npm i -g vercel

# 2. Local build must pass before touching Vercel at all
npm install
npm run build

# 3. Link the project
vercel link --yes

# 4. Push env vars to Vercel (Production + Preview)
vercel env add AZURE_SPEECH_KEY production
vercel env add AZURE_SPEECH_REGION production
vercel env add AZURE_SPEECH_KEY preview
vercel env add AZURE_SPEECH_REGION preview

# 5. Deploy straight to production
vercel --prod --yes
```

The final command prints the live production URL — that's the "Live URL"
deliverable.

**Automated post-deploy verification (agent runs this immediately, no pause):**

```bash
# Confirm the URL resolves
curl -s -o /dev/null -w "%{http_code}\n" https://<deployed-url>

# Confirm the API route actually works end-to-end, not just that the page loads
curl -s -X POST https://<deployed-url>/api/assess \
  -F "audio=@./test-assets/sample-30s.wav" | head -c 500
```

If a sample test WAV isn't available in the repo yet, the agent should generate
or request one before claiming this step passed — a 200 on the homepage alone
is not sufficient evidence the deploy works, since a wrong/typo'd Azure key
still serves the page fine and only fails on the API call.

**What the agent should NOT do:**
- Do not regenerate/rotate the Azure key without telling Anuj first.
- Do not commit `.env.local` or any file containing the raw key to git.
- Do not report "deployed successfully" based on the homepage status code alone —
  the `/api/assess` functional check above must actually return a score.

---

## 6. Verification checklist (run before submitting)

- [ ] `npm run build` passes clean, no type errors
- [ ] Upload path: reject a clip under 30s and over 45s (client-side message,
      and confirm server also rejects it if you bypass the client check)
- [ ] Record path (if implemented): mic prompt appears, auto-stops at 45s,
      produces a scored result
- [ ] Live Vercel URL loads with no setup/login required
- [ ] Live URL processes a real recording and returns overall score + word-level
      highlights with error types
- [ ] No audio or transcript persisted anywhere — confirm no DB/storage calls exist
      in the API route
- [ ] `.env.local` is in `.gitignore` and not committed
- [ ] `AZURE_SPEECH_KEY` regenerated at least once since it was shared in plaintext
      during setup, and the new key is what's live in Vercel
- [ ] README has exact setup + deploy steps (no missing steps a stranger couldn't
      follow)
- [ ] ARCHITECTURE.md covers: components/diagram, model choice + why, scoring/
      highlighting logic, DPDP compliance (storage, retention, consent, residency,
      deletion), trade-offs + next steps

---

## 7. Naming

Use "Pronunciation Check" consistently in:
- `package.json` → `name`
- README title
- Page `<title>` / metadata
- ARCHITECTURE.md title