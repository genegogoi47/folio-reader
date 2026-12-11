import type { EncodeMp3Response } from '../../workers/mp3Encoder.worker';

/**
 * Encode mono Float32 PCM audio into an MP3 Blob (64–80 kbps) inside a dedicated Web Worker.
 */
export function encodePcmToMp3(
  samples: Float32Array,
  sampleRate = 24000,
  kbps = 64,
): Promise<{ blob: Blob; durationSeconds: number }> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../../workers/mp3Encoder.worker.ts', import.meta.url), {
      type: 'module',
    });
    const id = crypto.randomUUID();

    worker.onmessage = (event: MessageEvent<EncodeMp3Response>) => {
      if (event.data.id !== id) return;
      worker.terminate();
      if (!event.data.ok) {
        reject(new Error(event.data.error));
        return;
      }
      const blob = new Blob([event.data.mp3Bytes as BlobPart], { type: 'audio/mpeg' });
      resolve({ blob, durationSeconds: event.data.durationSeconds });
    };

    worker.onerror = (err) => {
      worker.terminate();
      reject(new Error(err.message || 'MP3 worker failed.'));
    };

    worker.postMessage({ id, samples, sampleRate, kbps }, [samples.buffer]);
  });
}
