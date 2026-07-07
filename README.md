# Pronunciation Check

Stateless web app that evaluates 30-45 seconds of English speech and returns:
- Overall pronunciation score
- Word-level highlights (`mispronunciation`, `omission`, `insertion`, `unclear`)

No account system, no DB, and no persisted audio.

## Tech stack

- Next.js App Router
- Client-side recording/upload + WAV conversion (16kHz mono PCM)
- Single API route (`/api/assess`) calling Azure AI Speech Pronunciation Assessment

## Prerequisites

- Node.js 18+
- Azure Speech resource with:
  - `AZURE_SPEECH_KEY`
  - `AZURE_SPEECH_REGION` (short form, e.g. `centralindia`)

## Local setup

```bash
npm install
cp .env.example .env.local
```

Fill `.env.local`:

```bash
AZURE_SPEECH_KEY=your-key
AZURE_SPEECH_REGION=centralindia
```

Start app:

```bash
npm run dev
```

Open `http://localhost:3000`.

## Build check

```bash
npm run build
```

## Deploy to Vercel

```bash
npm i -g vercel
npm install
npm run build
vercel link --yes
vercel env add AZURE_SPEECH_KEY production
vercel env add AZURE_SPEECH_REGION production
vercel env add AZURE_SPEECH_KEY preview
vercel env add AZURE_SPEECH_REGION preview
vercel --prod --yes
```

## Functional post-deploy check

```bash
curl -s -o /dev/null -w "%{http_code}\n" https://<deployed-url>
curl -s -X POST https://<deployed-url>/api/assess -F "audio=@./test-assets/sample-30s.wav" | head -c 500
```

## Privacy

- Audio is processed in-memory only.
- No DB or object storage writes exist in the API route.
