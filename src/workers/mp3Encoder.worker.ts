import { Mp3Encoder } from '@breezystack/lamejs';

export type EncodeMp3Request = {
  id: string;
  samples: Float32Array;
  sampleRate: number;
  kbps?: number;
};

export type EncodeMp3Response =
  | { id: string; ok: true; mp3Bytes: Uint8Array; durationSeconds: number }
  | { id: string; ok: false; error: string };

self.onmessage = (event: MessageEvent<EncodeMp3Request>) => {
  const { id, samples, sampleRate, kbps = 64 } = event.data;
  try {
    const encoder = new Mp3Encoder(1, sampleRate, kbps);
    const int16 = new Int16Array(samples.length);
    for (let i = 0; i < samples.length; i += 1) {
      const clamped = Math.max(-1, Math.min(1, samples[i]));
      int16[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    }

    const blockSize = 1152;
    const chunks: Uint8Array[] = [];
    for (let i = 0; i < int16.length; i += blockSize) {
      const slice = int16.subarray(i, i + blockSize);
      const buf = encoder.encodeBuffer(slice);
      if (buf.length > 0) chunks.push(new Uint8Array(buf));
    }
    const tail = encoder.flush();
    if (tail.length > 0) chunks.push(new Uint8Array(tail));

    const totalBytes = chunks.reduce((sum, c) => sum + c.length, 0);
    const mp3Bytes = new Uint8Array(totalBytes);
    let offset = 0;
    for (const c of chunks) {
      mp3Bytes.set(c, offset);
      offset += c.length;
    }

    const durationSeconds = samples.length / Math.max(1, sampleRate);
    const response: EncodeMp3Response = { id, ok: true, mp3Bytes, durationSeconds };
    self.postMessage(response, { transfer: [mp3Bytes.buffer] });
  } catch (err) {
    const response: EncodeMp3Response = {
      id,
      ok: false,
      error: err instanceof Error ? err.message : 'MP3 encoding failed.',
    };
    self.postMessage(response);
  }
};
