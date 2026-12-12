import { concatPcm, encodeWav, PhononTTS, type LoadProgress } from 'phonon-tts';

export type GenerationMode = 'cpu-single' | 'cpu-multi' | 'webgpu' | 'auto';
export type ListeningPerformanceMode = GenerationMode;
export type TtsBackend = 'cpu-multi' | 'cpu-single' | 'webgpu';

export type CuratedVoice = {
  id: string;
  name: string;
  locale: string;
  description: string;
  url?: string;
};

export type RuntimeBackendStatus = {
  requestedMode: GenerationMode;
  requestedDevice: 'cpu' | 'webgpu' | 'auto';
  requestedThreads: number | 'auto';
  actualDevice: 'cpu' | 'webgpu' | null;
  actualThreads: number | null;
  deviceReason: string;
  threadsReason: string;
  modelLoadMs?: number;
  fallbackNotice?: string;
};

export type BenchmarkMeasurement = {
  mode: GenerationMode;
  actualDevice: 'cpu' | 'webgpu';
  actualThreads: number;
  modelLoadMs: number;
  generationMs: number;
  audioSeconds: number;
  realTimeFactor: number;
};

const VOICE_BASE = 'https://huggingface.co/gradium/phonon-voices/resolve/main/';

/**
 * Curated official English voices from gradium/phonon-voices plus the model's built-in default.
 */
export const CURATED_ENGLISH_VOICES: CuratedVoice[] = [
  {
    id: 'default',
    name: 'Clara (Default)',
    locale: 'Built-in English',
    description: 'Balanced, clear narration included with Folio.',
  },
  {
    id: 'Hadley',
    name: 'Hadley',
    locale: 'American English',
    description: 'Settled, even-toned and warm with crisp articulation.',
    url: `${VOICE_BASE}voices/bXwrkHhURL1VFJdG.safetensors`,
  },
  {
    id: 'Preston',
    name: 'Preston',
    locale: 'American English',
    description: 'Focused, steady lower register suited for non-fiction.',
    url: `${VOICE_BASE}voices/qIxlZ7Ei8KvWlyQH.safetensors`,
  },
  {
    id: 'Everly',
    name: 'Everly',
    locale: 'American English',
    description: 'Rounded, soft-edged tone with an easy, relaxed delivery.',
    url: `${VOICE_BASE}voices/vjFyp2BcCyTlUmYb.safetensors`,
  },
  {
    id: 'Miles',
    name: 'Miles',
    locale: 'American English',
    description: 'Resonant and expressive with natural dynamic range.',
    url: `${VOICE_BASE}voices/d9XCyhjo4JhkHF1d.safetensors`,
  },
  {
    id: 'Maeve',
    name: 'Maeve',
    locale: 'British English',
    description: 'Attentive, articulate British English narration.',
    url: `${VOICE_BASE}voices/6PWnV0Nq4wu7RVBT.safetensors`,
  },
];

const MODE_KEY = 'folio-generation-mode';
const VOICE_KEY = 'folio-selected-voice';

export function loadGenerationMode(): GenerationMode {
  try {
    const val = window.localStorage.getItem(MODE_KEY);
    if (val === 'cpu-single' || val === 'cpu-multi' || val === 'webgpu' || val === 'auto') {
      return val;
    }
  } catch {
    // Ignore storage errors.
  }
  return 'cpu-single';
}

export function saveGenerationMode(mode: GenerationMode): void {
  try {
    window.localStorage.setItem(MODE_KEY, mode);
  } catch {
    // Ignore storage errors.
  }
}

export function loadSelectedVoice(): string {
  try {
    return window.localStorage.getItem(VOICE_KEY) || 'default';
  } catch {
    return 'default';
  }
}

export function saveSelectedVoice(voiceId: string): void {
  try {
    window.localStorage.setItem(VOICE_KEY, voiceId);
  } catch {
    // Ignore storage errors.
  }
}

export function detectRuntimeCapabilities(): {
  crossOriginIsolated: boolean;
  hardwareConcurrency: number;
  hasWebGpu: boolean;
} {
  return {
    crossOriginIsolated: typeof window !== 'undefined' && Boolean(window.crossOriginIsolated),
    hardwareConcurrency: typeof navigator !== 'undefined' ? (navigator.hardwareConcurrency || 2) : 2,
    hasWebGpu: typeof navigator !== 'undefined' && 'gpu' in navigator,
  };
}

export function resolveGenerationConfig(mode: GenerationMode): {
  device: 'cpu' | 'webgpu' | 'auto';
  threads: number | 'auto';
} {
  switch (mode) {
    case 'cpu-single':
      return { device: 'cpu', threads: 1 };
    case 'cpu-multi':
      return { device: 'cpu', threads: 'auto' };
    case 'webgpu':
      return { device: 'webgpu', threads: 1 };
    case 'auto':
    default:
      return { device: 'auto', threads: 'auto' };
  }
}

export function getModeAvailability(
  mode: GenerationMode,
  caps = detectRuntimeCapabilities(),
): { available: boolean; reason?: string } {
  if (mode === 'cpu-multi' && !caps.crossOriginIsolated) {
    return {
      available: false,
      reason: 'Requires browser cross-origin isolation (COOP/COEP headers), which is not active on this host.',
    };
  }
  if (mode === 'webgpu' && !caps.hasWebGpu) {
    return {
      available: false,
      reason: 'WebGPU is not supported in this browser.',
    };
  }
  return { available: true };
}

export function buildRuntimeStatus(
  requestedMode: GenerationMode,
  tts: Pick<PhononTTS, 'device' | 'threads' | 'deviceReason' | 'threadsReason'>,
  modelLoadMs?: number,
): RuntimeBackendStatus {
  const cfg = resolveGenerationConfig(requestedMode);
  let fallbackNotice: string | undefined;

  if (requestedMode === 'cpu-multi' && tts.threads <= 1) {
    fallbackNotice = `Multiple CPU threads are unavailable in this browser (${tts.threadsReason}). Running in single-thread mode instead.`;
  } else if (requestedMode === 'webgpu' && tts.device !== 'webgpu') {
    fallbackNotice = `WebGPU could not be used (${tts.deviceReason}). Running on CPU instead.`;
  }

  return {
    requestedMode,
    requestedDevice: cfg.device,
    requestedThreads: cfg.threads,
    actualDevice: tts.device,
    actualThreads: tts.threads,
    deviceReason: tts.deviceReason,
    threadsReason: tts.threadsReason,
    modelLoadMs,
    fallbackNotice,
  };
}

export function splitTextForTts(text: string, maxCharsPerChunk = 420): string[] {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];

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

let activeTtsPromise: Promise<PhononTTS> | null = null;
let activeMode: GenerationMode | null = null;
let lastRuntimeStatus: RuntimeBackendStatus | null = null;
const statusListeners = new Set<(status: RuntimeBackendStatus | null) => void>();
const dynamicVoiceUrls = new Map<string, string>();

for (const v of CURATED_ENGLISH_VOICES) {
  if (v.url) dynamicVoiceUrls.set(v.id, v.url);
}

export function subscribeRuntimeStatus(listener: (status: RuntimeBackendStatus | null) => void): () => void {
  statusListeners.add(listener);
  listener(lastRuntimeStatus);
  return () => {
    statusListeners.delete(listener);
  };
}

function notifyRuntimeStatus(status: RuntimeBackendStatus | null): void {
  lastRuntimeStatus = status;
  for (const listener of statusListeners) {
    listener(status);
  }
}

export async function fetchMoreEnglishVoices(): Promise<CuratedVoice[]> {
  const response = await fetch('https://huggingface.co/gradium/phonon-voices/raw/main/voices.jsonl');
  if (!response.ok) throw new Error('Could not load additional voices right now.');
  const text = await response.text();
  const existingIds = new Set(CURATED_ENGLISH_VOICES.map((v) => v.id));
  const extra: CuratedVoice[] = [];

  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      const item = JSON.parse(line) as {
        filename?: string;
        name?: string;
        language?: string;
        locale?: string;
        description?: string;
      };
      if (item.language !== 'en' || !item.name || !item.filename || existingIds.has(item.name)) continue;
      const url = `${VOICE_BASE}${item.filename}`;
      dynamicVoiceUrls.set(item.name, url);
      extra.push({
        id: item.name,
        name: item.name,
        locale: item.locale === 'en-gb' ? 'British English' : 'American English',
        description: item.description ?? 'English narration voice',
        url,
      });
    } catch {
      // Skip malformed line.
    }
  }
  return extra.slice(0, 12);
}

export async function ensureNarrationEngineLoaded(
  mode: GenerationMode,
  onProgress?: (progress: LoadProgress) => void,
): Promise<PhononTTS> {
  if (activeTtsPromise && activeMode !== mode) {
    const old = await activeTtsPromise.catch(() => null);
    old?.dispose();
    activeTtsPromise = null;
    activeMode = null;
  }

  if (!activeTtsPromise) {
    activeMode = mode;
    const cfg = resolveGenerationConfig(mode);
    const loadStart = performance.now();
    activeTtsPromise = PhononTTS.load({
      lang: 'en',
      quant: 'q8',
      cache: true,
      device: cfg.device,
      threads: cfg.threads,
      onProgress,
    }).then((tts) => {
      const loadMs = Math.round(performance.now() - loadStart);
      notifyRuntimeStatus(buildRuntimeStatus(mode, tts, loadMs));
      return tts;
    }).catch((err) => {
      activeTtsPromise = null;
      activeMode = null;
      notifyRuntimeStatus(null);
      throw err;
    });
  }

  return activeTtsPromise;
}

export async function reconfigureNarrationEngine(mode: GenerationMode): Promise<RuntimeBackendStatus> {
  if (activeTtsPromise) {
    const old = await activeTtsPromise.catch(() => null);
    old?.dispose();
    activeTtsPromise = null;
    activeMode = null;
  }
  const tts = await ensureNarrationEngineLoaded(mode);
  const status = lastRuntimeStatus ?? buildRuntimeStatus(mode, tts);
  notifyRuntimeStatus(status);
  return status;
}

export async function disposeNarrationEngine(): Promise<void> {
  if (!activeTtsPromise) return;
  const pending = activeTtsPromise;
  activeTtsPromise = null;
  activeMode = null;
  const tts = await pending.catch(() => null);
  tts?.dispose();
  notifyRuntimeStatus(null);
}

async function resolveVoiceForEngine(tts: PhononTTS, voiceId: string): Promise<string | undefined> {
  if (!voiceId || voiceId === 'default') return undefined;
  if (tts.voices.includes(voiceId)) return voiceId;
  const url = dynamicVoiceUrls.get(voiceId);
  if (!url) return undefined;
  await tts.addVoice(voiceId, url);
  return voiceId;
}

export async function generateNarrationPcm(
  text: string,
  options: {
    voiceId: string;
    mode: GenerationMode;
    signal?: AbortSignal;
    onSetupProgress?: (progress: LoadProgress) => void;
    onChunkGenerated?: (chunksSoFar: number) => void;
  },
): Promise<{ samples: Float32Array; sampleRate: number; realTimeFactor: number }> {
  const startedAt = performance.now();
  const tts = await ensureNarrationEngineLoaded(options.mode, options.onSetupProgress);
  const voice = await resolveVoiceForEngine(tts, options.voiceId);

  const stream = tts.stream(text, { voice, signal: options.signal });
  const chunks: Float32Array[] = [];
  for await (const pcm of stream) {
    if (options.signal?.aborted) break;
    chunks.push(pcm);
    options.onChunkGenerated?.(chunks.length);
  }
  const stats = await stream.done;
  if (stats.cancelled || options.signal?.aborted) {
    throw new Error('Audio preparation cancelled.');
  }

  const samples = concatPcm(chunks);
  const audioSeconds = samples.length / Math.max(1, tts.sampleRate);
  const elapsedSeconds = (performance.now() - startedAt) / 1000;
  const realTimeFactor = elapsedSeconds > 0 ? audioSeconds / elapsedSeconds : 1;

  return { samples, sampleRate: tts.sampleRate, realTimeFactor };
}

export async function previewVoiceSample(
  voiceId: string,
  mode: GenerationMode,
): Promise<Blob> {
  const tts = await ensureNarrationEngineLoaded(mode);
  const voice = await resolveVoiceForEngine(tts, voiceId);
  const pcm = await tts.synth('Welcome to Folio. Settle in and enjoy your book.', { voice });
  return encodeWav(pcm, tts.sampleRate);
}

export async function runGenerationBenchmark(mode: GenerationMode): Promise<BenchmarkMeasurement> {
  const status = await reconfigureNarrationEngine(mode);
  const testSentence = 'Folio measures local narration speed using this short benchmark sentence.';
  const genStart = performance.now();
  const tts = await ensureNarrationEngineLoaded(mode);
  const pcm = await tts.synth(testSentence);
  const generationMs = Math.round(performance.now() - genStart);
  const audioSeconds = pcm.length / Math.max(1, tts.sampleRate);
  const realTimeFactor = generationMs > 0 ? audioSeconds / (generationMs / 1000) : 0;

  return {
    mode,
    actualDevice: tts.device,
    actualThreads: tts.threads,
    modelLoadMs: status.modelLoadMs ?? 0,
    generationMs,
    audioSeconds,
    realTimeFactor,
  };
}
