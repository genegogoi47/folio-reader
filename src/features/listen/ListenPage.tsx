import { useState } from 'react';
import { Cpu, Headphones, Play, Sparkles, Trash2 } from 'lucide-react';
import {
  detectPhononCapabilities,
  PHONON_VOICES,
  type TtsBackend,
} from '../../core/audio/phononAdapter';
import type { StoredAudioSegment } from '../../core/storage/audioLibrary';
import '../../styles/listen.css';

type Props = {
  segments: StoredAudioSegment[];
  activeSegment: StoredAudioSegment | null;
  generatingStatus: string | null;
  onPlaySegment: (segment: StoredAudioSegment) => void;
  onDeleteSegment: (id: string) => void;
  selectedVoice: string;
  onSelectVoice: (voiceId: string) => void;
  selectedBackend: TtsBackend;
  onSelectBackend: (backend: TtsBackend) => void;
};

export function ListenPage({
  segments,
  activeSegment,
  generatingStatus,
  onPlaySegment,
  onDeleteSegment,
  selectedVoice,
  onSelectVoice,
  selectedBackend,
  onSelectBackend,
}: Props) {
  const [caps] = useState(() => detectPhononCapabilities());

  return (
    <div className="listen-page">
      <header className="page-header">
        <div>
          <p className="eyebrow">YOUR LISTENING SPACE</p>
          <h1>Let the words <em>find their voice.</em></h1>
          <p className="page-subtitle">On-device narration saved locally as MP3 for offline and background listening.</p>
        </div>
      </header>

      <div className="listen-grid">
        <section className="listen-panel">
          <span className="eyebrow">PHONON 31M ENGINE</span>
          <h3>Voice &amp; Hardware Backend</h3>
          <div className="listen-controls-row">
            <select className="listen-select" value={selectedVoice} onChange={(e) => onSelectVoice(e.target.value)} aria-label="Select narration voice">
              {PHONON_VOICES.map((v) => (
                <option key={v.id} value={v.id}>{v.label} ({v.accent})</option>
              ))}
            </select>
            <select className="listen-select" value={selectedBackend} onChange={(e) => onSelectBackend(e.target.value as TtsBackend)} aria-label="Select compute backend">
              <option value="cpu-multi">CPU Multithreaded {caps.crossOriginIsolated ? '(Ready)' : '(Needs COOP/COEP)'}</option>
              <option value="cpu-single">CPU Single-thread (Compatible)</option>
              {caps.hasWebGpu && <option value="webgpu">WebGPU (Optional)</option>}
            </select>
          </div>
          <p style={{ margin: 0, fontSize: 12, color: 'var(--muted-dark)' }}>
            <Cpu size={13} style={{ verticalAlign: '-2px', marginRight: 5 }} />
            Detected {caps.hardwareConcurrency} CPU threads · Recommended: <strong>{caps.recommendedBackend}</strong>.
          </p>
          <p style={{ margin: 0, fontSize: 11, color: 'var(--muted-dark)' }}>
            Engine: <strong>Phonon 31M (`phonon-tts` WASM/WebGPU)</strong> — downloads ~65 MB English checkpoint once and caches in browser Cache API for offline use.
          </p>
          {generatingStatus && (
            <div className="pdf-import-message pdf-import-message--success" role="status">
              <Sparkles size={15} /> <span>{generatingStatus}</span>
            </div>
          )}
        </section>

        <section className="listen-panel">
          <span className="eyebrow">OFFLINE MP3 LIBRARY</span>
          <h3>Saved Audio Segments ({segments.length})</h3>
          <p style={{ margin: 0, fontSize: 12, color: 'var(--muted-dark)' }}>
            Generated audio is encoded at 64 kbps mono MP3 in a background worker and stored in IndexedDB so playback continues reliably offline.
          </p>
        </section>
      </div>

      <section className="audio-segment-list" aria-label="Saved audio segments">
        {segments.length === 0 ? (
          <div className="empty-search" style={{ marginTop: 18 }}>
            <Headphones size={24} />
            <strong>No saved audio yet</strong>
            <span>Open a PDF, EPUB, or TXT book and tap the headphones button in the reader toolbar.</span>
          </div>
        ) : (
          segments.map((seg) => (
            <div className="audio-segment-card" key={seg.id}>
              <div className="audio-segment-meta">
                <strong>{seg.bookTitle} · {seg.sectionLabel}</strong>
                <span>{seg.bookAuthor} · {Math.round(seg.durationSeconds)}s · {seg.bitrateKbps} kbps MP3{seg.lastPositionSeconds && seg.lastPositionSeconds > 1 ? ` · Resume at ${Math.floor(seg.lastPositionSeconds)}s` : ''}</span>
                {seg.textExcerpt && <span style={{ fontStyle: 'italic', opacity: 0.85 }}>“{seg.textExcerpt}…”</span>}
              </div>
              <div className="listen-controls-row">
                <button className="button button--primary" onClick={() => onPlaySegment(seg)}>
                  <Play size={14} /> {activeSegment?.id === seg.id ? 'Playing' : 'Play'}
                </button>
                <button className="icon-button bordered" onClick={() => onDeleteSegment(seg.id)} aria-label="Delete saved audio">
                  <Trash2 size={15} />
                </button>
              </div>
            </div>
          ))
        )}
      </section>
    </div>
  );
}
