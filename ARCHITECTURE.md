# Pronunciation Check Architecture

## Components

- UI (`/app/page.tsx`)
- Audio conversion helper (`/lib/audio.ts`)
- Assessment API (`/app/api/assess/route.ts`)

```text
Browser (Upload or Record)
  -> decode + re-encode to 16kHz mono WAV
  -> POST /api/assess (multipart form-data)
Next.js API Route (Node runtime)
  -> validate WAV + 30-45s server-side
  -> Azure Speech Pronunciation Assessment
  -> return scores + word highlights
Browser renders scores
```

## Model Choice

Uses Azure AI Speech Pronunciation Assessment (unscripted) to avoid needing a reference transcript and to return pronunciation quality metrics suitable for conversational speech checks.

## Scoring + Highlighting Logic

- Overall scores come from `PronunciationAssessmentResult`:
  - `accuracyScore`
  - `fluencyScore`
  - `completenessScore`
  - `pronunciationScore`
- Word-level highlights are extracted from detailed JSON:
  - direct mapping for `mispronunciation`, `omission`, `insertion`
  - `unclear` inferred when no explicit error but very low accuracy (<55)

## DPDP Compliance Notes

- Storage: no persistent storage for audio/transcripts in this app.
- Retention: none at app layer; request-scoped memory only.
- Consent: explicit user action required for upload/record; browser-native mic permission prompt.
- Residency: Speech region is configurable and should be set to approved geography (`centralindia`).
- Deletion: no stored artifacts, so no deletion workflow needed at app layer.

## Trade-offs

- Strict WAV-only API input makes server validation simple and predictable.
- `recognizeOnceAsync` is optimized for short clips (aligned with 30-45s constraint) and simpler than continuous recognition.
- In-browser conversion improves backend consistency but increases client CPU use on low-end devices.

## Next Steps

- Add end-to-end test fixture for `/api/assess` using deterministic sample clips.
- Add richer word/phoneme timeline visualization.
- Add rate limiting for abuse prevention.
