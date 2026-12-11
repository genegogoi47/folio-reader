import { concatPcm, PhononTTS, type LoadProgress } from 'phonon-tts';

export type TtsBackend = 'cpu-multi' | 'cpu-single' | 'webgpu';

export type PhononCapabilities = {
  crossOriginIsolated: boolean;
  hardwareConcurrency: number;
  hasWebGpu: boolean;
  recommendedBackend: TtsBackend;
};

export type PhononVoice = {
  id: string;
  label: string;
  accent: string;
};

export const PHONON_VOICES: PhononVoice[] = [
  { id: 'default', label: 'Default (Phonon EN)', accent: 'English · Built-in' },
];

export type PhononRuntimeInfo = {
  loaded: boolean;
  device?: string;
  deviceReason?: string;
  threads?: number;
  threadsReason?: string;
  voices?: string[];
};

let activeTtsPromise: Promise<PhononTTS> | null = null;
let activeTtsBackend: TtsBackend | null = null;

/**
 * Inspect browser capabilities without blindly forcing WebGPU.
 * Multithreaded CPU is preferred when cross-origin isolation is active.
 */
export function detectPhononCapabilities(): PhononCapabilities {
  const crossOriginIsolated = typeof window !== 'undefined' && Boolean(window.crossOriginIsolated);
  const hardwareConcurrency = typeof navigator !== 'undefined' ? (navigator.hardwareConcurrency || 2) : 2;
  const hasWebGpu = typeof navigator !== 'undefined' && 'gpu' in navigator;

  const recommendedBackend: TtsBackend =
    crossOriginIsolated && hardwareConcurrency >= 4 ? 'cpu-multi' : 'cpu-single';

  return {
    crossOriginIsolated,
    hardwareConcurrency,
    hasWebGpu,
    recommendedBackend,
  };
}

/**
 * Split long page/section text into safe sentence-aligned chunks
 * respecting a ~5-minute audio generation safety cap (~750 words).
 */
export function splitTextForTts(text: string, maxCharsPerChunk = 420): string[] {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];

  // Enforce a 4,500-character (~5 min spoken) safety cap per foreground job.
  const capped = cleaned.slice(0, 4500);
  const sentences = capped.match(/[^.!?]+[.!?]+|[^.!?]+$/g) ?? [capped];
  const chunks: string[] = [];
  let current = '';

  for (const sentence of sentences) {
    const s = sentence.trim();
    if (!s) continue;
    if (current.length + s.length + 1 <= maxCharsPerChunk) {
      current = current ? `${current} ${s}` : s;
    } else {
      if (current) chunks.push(current);
      current = s;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

export async function ensurePhononLoaded(
  backend: TtsBackend,
  onDownloadProgress?: (progress: LoadProgress) => void,
): Promise<{ tts: PhononTTS; info: PhononRuntimeInfo }> {
  if (activeTtsPromise && activeTtsBackend !== backend) {
    const old = await activeTtsPromise.catch(() => null);
    old?.dispose();
    activeTtsPromise = null;
    activeTtsBackend = null;
  }

  if (!activeTtsPromise) {
    activeTtsBackend = backend;
    activeTtsPromise = PhononTTS.load({
      lang: 'en',
      quant: 'q8',
      cache: true,
      device: backend === 'webgpu' ? 'webgpu' : 'cpu',
      threads: backend === 'cpu-single' ? 1 : 'auto',
      onProgress: onDownloadProgress,
    }).catch((err) => {
      activeTtsPromise = null;
      activeTtsBackend = null;
      throw err;
    });
  }

  const tts = await activeTtsPromise;
  return {
    tts,
    info: {
      loaded: true,
      device: tts.device,
      deviceReason: tts.deviceReason,
      threads: tts.threads,
      threadsReason: tts.threadsReason,
      voices: tts.voices,
    },
  };
}

export async function disposePhonon(): Promise<void> {
  if (!activeTtsPromise) return;
  const pending = activeTtsPromise;
  activeTtsPromise = null;
  activeTtsBackend = null;
  const tts = await pending.catch(() => null);
  tts?.dispose();
}

/**
 * Generate real on-device 24 kHz mono Float32 PCM speech using Gradium's Phonon 31M
 * WebAssembly/WebGPU worker runtime (`phonon-tts`).
 */
export async function generateNarrationPcm(
  text: string,
  options: {
    voiceId?: string;
    backend: TtsBackend;
    signal?: AbortSignal;
    onDownloadProgress?: (progress: LoadProgress) => void;
    onChunkGenerated?: (chunksSoFar: number) => void;
  },
): Promise<{ samples: Float32Array; sampleRate: number; info: PhononRuntimeInfo }> {
  const { tts, info } = await ensurePhononLoaded(options.backend, options.onDownloadProgress);
  const voice =
    options.voiceId && options.voiceId !== 'default' && tts.voices.includes(options.voiceId)
      ? options.voiceId
      : undefined;

  const stream = tts.stream(text, { voice, signal: options.signal });
  const chunks: Float32Array[] = [];
  for await (const pcm of stream) {
    if (options.signal?.aborted) break;
    chunks.push(pcm);
    options.onChunkGenerated?.(chunks.length);
  }
  const stats = await stream.done;
  if (stats.cancelled || options.signal?.aborted) {
    throw new Error('Audio generation cancelled.');
  }

  return {
    samples: concatPcm(chunks),
    sampleRate: tts.sampleRate,
    info,
  };
}
