'use client';

import { useCallback, useMemo, useRef, useState } from 'react';
import { convertToWav16kMono } from '@/lib/audio';
import type { AssessmentResponse, WordFeedback } from '@/lib/types';

const RECOMMENDED_MIN_SECONDS = 30;
const RECOMMENDED_MAX_SECONDS = 45;
const ACCEPT_MIN_SECONDS = 1;
const ACCEPT_MAX_SECONDS = 45;

function formatSeconds(seconds: number): string {
  const whole = Math.max(0, Math.ceil(seconds));
  const mm = String(Math.floor(whole / 60)).padStart(2, '0');
  const ss = String(whole % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

function recommendationText(errorType: WordFeedback['errorType']): string {
  switch (errorType) {
    case 'mispronunciation':
      return 'Slow down on this word and stress each syllable clearly.';
    case 'omission':
      return 'You skipped this word. Keep a steadier pace and include it fully.';
    case 'insertion':
      return 'An extra word/sound was added. Reduce filler and tighten phrasing.';
    case 'unclear':
      return 'This word was unclear. Increase volume and separate consonants.';
    default:
      return '';
  }
}

export default function HomePage() {
  const [status, setStatus] = useState<string>('Idle');
  const [error, setError] = useState<string>('');
  const [result, setResult] = useState<AssessmentResponse | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [countdown, setCountdown] = useState(RECOMMENDED_MAX_SECONDS);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const cutoffRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stopRecording = useCallback(() => {
    if (cutoffRef.current) {
      clearTimeout(cutoffRef.current);
      cutoffRef.current = null;
    }

    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }

    recorderRef.current?.stop();
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setIsRecording(false);
    setCountdown(RECOMMENDED_MAX_SECONDS);
  }, []);

  const submitBlob = useCallback(async (blob: Blob) => {
    setError('');
    setResult(null);
    setStatus('Preparing audio...');
    setIsSubmitting(true);

    try {
      const { blob: wavBlob, durationSeconds } = await convertToWav16kMono(blob);

      if (durationSeconds < ACCEPT_MIN_SECONDS || durationSeconds > ACCEPT_MAX_SECONDS) {
        throw new Error(
          `Recommended length is ${RECOMMENDED_MIN_SECONDS}-${RECOMMENDED_MAX_SECONDS}s. Accepted window is ${ACCEPT_MIN_SECONDS}-${ACCEPT_MAX_SECONDS}s. Current length: ${durationSeconds.toFixed(1)}s`
        );
      }

      const formData = new FormData();
      formData.append('audio', wavBlob, 'speech.wav');

      setStatus('Assessing pronunciation...');
      const response = await fetch('/api/assess', {
        method: 'POST',
        body: formData
      });

      const rawBody = await response.text();
      let payload: Record<string, unknown> = {};
      try {
        payload = rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : {};
      } catch {
        payload = {};
      }

      if (!response.ok) {
        const apiError = typeof payload.error === 'string' ? payload.error : '';
        const fallback = rawBody.startsWith('<!DOCTYPE')
          ? `Server returned ${response.status}. Check /api/assess server logs.`
          : rawBody.slice(0, 240);
        throw new Error(apiError || fallback || 'Assessment failed.');
      }

      setResult(payload as AssessmentResponse);
      setStatus('Complete');
    } catch (err) {
      setStatus('Failed');
      setError(err instanceof Error ? err.message : 'Unexpected error');
    } finally {
      setIsSubmitting(false);
    }
  }, []);

  const onFileChange = useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      if (!file) {
        return;
      }
      await submitBlob(file);
      event.target.value = '';
    },
    [submitBlob]
  );

  const startRecording = useCallback(async () => {
    try {
      setError('');
      setResult(null);
      setStatus('Requesting microphone permission...');

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;
      chunksRef.current = [];

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = async () => {
        const recorded = new Blob(chunksRef.current, { type: 'audio/webm' });
        chunksRef.current = [];
        if (recorded.size > 0) {
          await submitBlob(recorded);
        }
      };

      recorder.start();
      setStatus('Recording...');
      setIsRecording(true);
      setCountdown(RECOMMENDED_MAX_SECONDS);

      const started = Date.now();
      timerRef.current = setInterval(() => {
        const elapsed = (Date.now() - started) / 1000;
        setCountdown(Math.max(0, RECOMMENDED_MAX_SECONDS - elapsed));
      }, 250);

      cutoffRef.current = setTimeout(() => {
        stopRecording();
      }, RECOMMENDED_MAX_SECONDS * 1000);
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotAllowedError') {
        setError('Microphone access denied. Please allow access and try again.');
      } else if (name === 'NotFoundError') {
        setError('No microphone detected. Connect one and retry.');
      } else {
        setError('Could not start recording.');
      }
      setStatus('Idle');
      setIsRecording(false);
    }
  }, [stopRecording, submitBlob]);

  const ringStyle = useMemo(() => {
    const progress = Math.max(0, Math.min(1, countdown / RECOMMENDED_MAX_SECONDS));
    return {
      background: `conic-gradient(#0f766e ${progress * 360}deg, #dbeafe 0deg)`
    };
  }, [countdown]);

  const issueCounts = useMemo(() => {
    if (!result) {
      return null;
    }
    const counts = {
      mispronunciation: 0,
      omission: 0,
      insertion: 0,
      unclear: 0
    };
    result.words.forEach((word) => {
      if (word.errorType !== 'none') {
        counts[word.errorType] += 1;
      }
    });
    return counts;
  }, [result]);

  return (
    <main className="stack">
      <section>
        <h1>Pronunciation Check</h1>
        <p>Upload or record 30-45 seconds of English speech to receive an overall score and word-level error highlights.</p>
      </section>

      <section className="card stack">
        <div>
          <label htmlFor="audio-upload">Upload Audio</label>
          <input id="audio-upload" type="file" accept="audio/*" onChange={onFileChange} disabled={isSubmitting || isRecording} />
        </div>

        <div className="row">
          <button type="button" onClick={startRecording} disabled={isSubmitting || isRecording}>
            Start Recording
          </button>
          <button type="button" className="secondary" onClick={stopRecording} disabled={!isRecording}>
            Stop
          </button>
          <span className="badge">
            Recommended: {RECOMMENDED_MIN_SECONDS}-{RECOMMENDED_MAX_SECONDS}s (accepted: {ACCEPT_MIN_SECONDS}-{ACCEPT_MAX_SECONDS}s)
          </span>
        </div>

        <div className="row">
          <div
            style={{
              ...ringStyle,
              width: 56,
              height: 56,
              borderRadius: '50%',
              display: 'grid',
              placeItems: 'center'
            }}
          >
            <div style={{ width: 43, height: 43, borderRadius: '50%', background: '#fff', display: 'grid', placeItems: 'center', fontSize: 12, fontWeight: 700 }}>
              {formatSeconds(countdown)}
            </div>
          </div>
          <span className="badge">{status}</span>
          {isSubmitting ? <span className="badge">Processing...</span> : null}
        </div>

        {error ? <p className="error">{error}</p> : null}
      </section>

      {result ? (
        <section className="card stack">
          <h2>Assessment Result</h2>
          <div className="row">
            <span className="score">{result.overallScore.toFixed(1)}</span>
            <span className="badge">Accuracy: {result.accuracyScore.toFixed(1)}</span>
            <span className="badge">Fluency: {result.fluencyScore.toFixed(1)}</span>
            <span className="badge">Completeness: {result.completenessScore.toFixed(1)}</span>
          </div>

          <div className="stack">
            <h2>Transcript</h2>
            {result.transcript ? <p>{result.transcript}</p> : <p>No transcript returned by speech service.</p>}
            <div className="transcript">
              {result.transcriptWords.map((word, index) => (
                <span key={`${word.word}-${index}`} className={`token ${word.errorType !== 'none' ? word.errorType : 'neutral'}`}>
                  {word.word}
                </span>
              ))}
            </div>
          </div>

          {issueCounts ? (
            <div className="row">
              <span className="badge">Mispronunciation: {issueCounts.mispronunciation}</span>
              <span className="badge">Omission: {issueCounts.omission}</span>
              <span className="badge">Insertion: {issueCounts.insertion}</span>
              <span className="badge">Unclear: {issueCounts.unclear}</span>
            </div>
          ) : null}

          <h2>What To Improve</h2>
          <ul className="words">
            {result.words.length === 0 ? (
              <li>
                <span>No word-level issues found.</span>
              </li>
            ) : (
              result.words.map((word, index) => (
                <li key={`${word.word}-${index}`}>
                  <span>
                    <strong>{word.word}</strong> ({word.accuracyScore.toFixed(1)})
                    <br />
                    {recommendationText(word.errorType)}
                  </span>
                  <span className={`tag ${word.errorType}`}>{word.errorType}</span>
                </li>
              ))
            )}
          </ul>
          <p className="ok">Done. Audio is processed in-memory only and not persisted.</p>
        </section>
      ) : null}
    </main>
  );
}
