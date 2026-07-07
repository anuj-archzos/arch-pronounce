import { NextResponse } from 'next/server';
import * as sdk from 'microsoft-cognitiveservices-speech-sdk';
import type { AssessmentResponse, WordFeedback } from '@/lib/types';

export const runtime = 'nodejs';

const RECOMMENDED_MIN_SECONDS = 30;
const RECOMMENDED_MAX_SECONDS = 45;
const ACCEPT_MIN_SECONDS = 1;
const ACCEPT_MAX_SECONDS = 45;

type WavMeta = {
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  dataSize: number;
  durationSeconds: number;
};

function readAscii(view: DataView, start: number, length: number): string {
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += String.fromCharCode(view.getUint8(start + i));
  }
  return out;
}

function parseWavMetadata(buffer: ArrayBuffer): WavMeta {
  const view = new DataView(buffer);

  if (buffer.byteLength < 44) {
    throw new Error('Audio payload is too small.');
  }

  const riff = readAscii(view, 0, 4);
  const wave = readAscii(view, 8, 4);

  if (riff !== 'RIFF' || wave !== 'WAVE') {
    throw new Error('Only WAV files are accepted by the API.');
  }

  let offset = 12;
  let sampleRate = 0;
  let channels = 0;
  let bitsPerSample = 0;
  let dataSize = 0;

  while (offset + 8 <= buffer.byteLength) {
    const chunkId = readAscii(view, offset, 4);
    const chunkSize = view.getUint32(offset + 4, true);
    offset += 8;

    if (chunkId === 'fmt ') {
      const format = view.getUint16(offset, true);
      channels = view.getUint16(offset + 2, true);
      sampleRate = view.getUint32(offset + 4, true);
      bitsPerSample = view.getUint16(offset + 14, true);

      if (format !== 1) {
        throw new Error('Only PCM WAV audio is supported.');
      }
    }

    if (chunkId === 'data') {
      dataSize = chunkSize;
      break;
    }

    offset += chunkSize + (chunkSize % 2);
  }

  if (!sampleRate || !channels || !bitsPerSample || !dataSize) {
    throw new Error('Invalid WAV metadata.');
  }

  const bytesPerSecond = sampleRate * channels * (bitsPerSample / 8);
  if (!bytesPerSecond) {
    throw new Error('Invalid WAV metadata for duration calculation.');
  }

  return {
    sampleRate,
    channels,
    bitsPerSample,
    dataSize,
    durationSeconds: dataSize / bytesPerSecond
  };
}

function classifyErrorType(raw: string | undefined): WordFeedback['errorType'] {
  switch ((raw ?? '').toLowerCase()) {
    case 'mispronunciation':
      return 'mispronunciation';
    case 'omission':
      return 'omission';
    case 'insertion':
      return 'insertion';
    default:
      return 'none';
  }
}

function normalizeWord(word: WordFeedback): WordFeedback {
  if (word.errorType === 'none' && word.accuracyScore < 55) {
    return { ...word, errorType: 'unclear' };
  }
  return word;
}

type ParsedWord = {
  Word?: string;
  PronunciationAssessment?: {
    ErrorType?: string;
    AccuracyScore?: number;
  };
};

type ParsedSpeechJson = {
  NBest?: Array<{
    Words?: ParsedWord[];
  }>;
};

function extractTranscriptWords(rawJson: string): WordFeedback[] {
  let parsed: ParsedSpeechJson;
  try {
    parsed = JSON.parse(rawJson) as ParsedSpeechJson;
  } catch {
    return [];
  }

  const nbest = parsed?.NBest?.[0];
  const words = Array.isArray(nbest?.Words) ? nbest.Words : [];

  return words
    .map((entry: ParsedWord) => {
      const value = String(entry?.Word ?? '').trim();
      if (!value) {
        return null;
      }

      const errorType = classifyErrorType(entry?.PronunciationAssessment?.ErrorType);
      const accuracy = Number(entry?.PronunciationAssessment?.AccuracyScore ?? 0);
      return {
        word: value,
        errorType,
        accuracyScore: Number.isFinite(accuracy) ? accuracy : 0
      } as WordFeedback;
    })
    .filter((word: WordFeedback | null): word is WordFeedback => word !== null)
    .map(normalizeWord);
}

export async function POST(request: Request): Promise<Response> {
  try {
    const key = process.env.AZURE_SPEECH_KEY;
    const region = process.env.AZURE_SPEECH_REGION;

    if (!key || !region) {
      return NextResponse.json(
        { error: 'Server is missing AZURE_SPEECH_KEY or AZURE_SPEECH_REGION.' },
        { status: 500 }
      );
    }

    const formData = await request.formData();
    const audio = formData.get('audio');

    if (!(audio instanceof File)) {
      return NextResponse.json({ error: 'Missing audio file.' }, { status: 400 });
    }

    const buffer = await audio.arrayBuffer();
    const wav = parseWavMetadata(buffer);

    if (wav.durationSeconds < ACCEPT_MIN_SECONDS || wav.durationSeconds > ACCEPT_MAX_SECONDS) {
      return NextResponse.json(
        {
          error: `Recommended length is ${RECOMMENDED_MIN_SECONDS}-${RECOMMENDED_MAX_SECONDS}s. Accepted window is ${ACCEPT_MIN_SECONDS}-${ACCEPT_MAX_SECONDS}s. Received ${wav.durationSeconds.toFixed(1)}s.`
        },
        { status: 400 }
      );
    }

    if (wav.sampleRate !== 16000 || wav.channels !== 1 || wav.bitsPerSample !== 16) {
      return NextResponse.json(
        {
          error: 'Audio must be 16kHz mono 16-bit PCM WAV. Re-encode and retry.'
        },
        { status: 400 }
      );
    }

    const speechConfig = sdk.SpeechConfig.fromSubscription(key, region);
    speechConfig.speechRecognitionLanguage = 'en-US';
    speechConfig.outputFormat = sdk.OutputFormat.Detailed;

    const pushStream = sdk.AudioInputStream.createPushStream(sdk.AudioStreamFormat.getWaveFormatPCM(16000, 16, 1));
    pushStream.write(buffer);
    pushStream.close();

    const audioConfig = sdk.AudioConfig.fromStreamInput(pushStream);
    const recognizer = new sdk.SpeechRecognizer(speechConfig, audioConfig);

    const pronunciationConfig = new sdk.PronunciationAssessmentConfig(
      '',
      sdk.PronunciationAssessmentGradingSystem.HundredMark,
      sdk.PronunciationAssessmentGranularity.Phoneme,
      true
    );

    pronunciationConfig.enableProsodyAssessment = true;
    pronunciationConfig.enableMiscue = true;
    pronunciationConfig.applyTo(recognizer);

    const result = await new Promise<sdk.SpeechRecognitionResult>((resolve, reject) => {
      recognizer.recognizeOnceAsync(resolve, reject);
    });

    recognizer.close();

    if (result.reason !== sdk.ResultReason.RecognizedSpeech) {
      const detail = sdk.CancellationDetails.fromResult(result);
      return NextResponse.json(
        {
          error: `Speech service failed: ${detail.reason} ${detail.errorDetails ?? ''}`.trim()
        },
        { status: 502 }
      );
    }

    const pa = sdk.PronunciationAssessmentResult.fromResult(result);
    const transcriptWords = extractTranscriptWords(result.properties.getProperty(sdk.PropertyId.SpeechServiceResponse_JsonResult) || '');
    const response: AssessmentResponse = {
      overallScore: pa.pronunciationScore,
      accuracyScore: pa.accuracyScore,
      fluencyScore: pa.fluencyScore,
      completenessScore: pa.completenessScore,
      pronunciationScore: pa.pronunciationScore,
      transcript: result.text || '',
      transcriptWords,
      words: transcriptWords.filter((word) => word.errorType !== 'none')
    };

    return NextResponse.json(response);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown server error.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
