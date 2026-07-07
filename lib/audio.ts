export type WavConversionResult = {
  blob: Blob;
  durationSeconds: number;
};

const TARGET_SAMPLE_RATE = 16000;
const TARGET_CHANNELS = 1;

function interleave(samples: Float32Array[]): Float32Array {
  if (samples.length === 1) {
    return samples[0];
  }

  const left = samples[0];
  const right = samples[1];
  const merged = new Float32Array(left.length + right.length);

  for (let i = 0, j = 0; i < left.length; i += 1, j += 2) {
    merged[j] = left[i];
    merged[j + 1] = right[i];
  }

  return merged;
}

function encodeWav(samples: Float32Array, sampleRate: number, channels: number): ArrayBuffer {
  const bytesPerSample = 2;
  const dataLength = samples.length * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataLength);
  const view = new DataView(buffer);

  let offset = 0;
  const writeString = (value: string): void => {
    for (let i = 0; i < value.length; i += 1) {
      view.setUint8(offset + i, value.charCodeAt(i));
    }
    offset += value.length;
  };

  writeString('RIFF');
  view.setUint32(offset, 36 + dataLength, true);
  offset += 4;
  writeString('WAVE');
  writeString('fmt ');
  view.setUint32(offset, 16, true);
  offset += 4;
  view.setUint16(offset, 1, true);
  offset += 2;
  view.setUint16(offset, channels, true);
  offset += 2;
  view.setUint32(offset, sampleRate, true);
  offset += 4;
  view.setUint32(offset, sampleRate * channels * bytesPerSample, true);
  offset += 4;
  view.setUint16(offset, channels * bytesPerSample, true);
  offset += 2;
  view.setUint16(offset, bytesPerSample * 8, true);
  offset += 2;
  writeString('data');
  view.setUint32(offset, dataLength, true);
  offset += 4;

  for (let i = 0; i < samples.length; i += 1, offset += 2) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }

  return buffer;
}

async function decodeAudio(file: Blob): Promise<AudioBuffer> {
  const data = await file.arrayBuffer();
  const context = new AudioContext();

  try {
    return await context.decodeAudioData(data.slice(0));
  } finally {
    await context.close();
  }
}

export async function convertToWav16kMono(file: Blob): Promise<WavConversionResult> {
  const decoded = await decodeAudio(file);
  const durationSeconds = decoded.duration;

  const offline = new OfflineAudioContext(
    TARGET_CHANNELS,
    Math.ceil(decoded.duration * TARGET_SAMPLE_RATE),
    TARGET_SAMPLE_RATE
  );

  const source = offline.createBufferSource();
  source.buffer = decoded;
  source.connect(offline.destination);
  source.start(0);

  const rendered = await offline.startRendering();
  const channels: Float32Array[] = [];

  for (let i = 0; i < Math.min(decoded.numberOfChannels, 2); i += 1) {
    channels.push(rendered.getChannelData(i));
  }

  const mono = channels.length === 0 ? rendered.getChannelData(0) : interleave(channels);
  const wav = encodeWav(mono, TARGET_SAMPLE_RATE, TARGET_CHANNELS);

  return {
    blob: new Blob([wav], { type: 'audio/wav' }),
    durationSeconds
  };
}
