import { useState } from 'react';
import { Check, LoaderCircle, Volume2, X } from 'lucide-react';
import {
  CURATED_ENGLISH_VOICES,
  fetchMoreEnglishVoices,
  previewVoiceSample,
  type CuratedVoice,
  type ListeningPerformanceMode,
} from '../../core/audio/phononAdapter';

type Props = {
  open: boolean;
  onClose: () => void;
  selectedVoice: string;
  onSelectVoice: (voiceId: string) => void;
  performanceMode: ListeningPerformanceMode;
  onChangePerformance: (mode: ListeningPerformanceMode) => void;
  onToast: (message: string) => void;
};

export function ListeningSettingsModal({
  open,
  onClose,
  selectedVoice,
  onSelectVoice,
  performanceMode,
  onChangePerformance,
  onToast,
}: Props) {
  const [voices, setVoices] = useState<CuratedVoice[]>(CURATED_ENGLISH_VOICES);
  const [loadingMore, setLoadingMore] = useState(false);
  const [previewingId, setPreviewingId] = useState<string | null>(null);

  if (!open) return null;

  const handlePreview = async (voiceId: string) => {
    if (previewingId) return;
    setPreviewingId(voiceId);
    try {
      const wavBlob = await previewVoiceSample(voiceId, performanceMode);
      const url = URL.createObjectURL(wavBlob);
      const audio = new Audio(url);
      audio.onended = () => URL.revokeObjectURL(url);
      await audio.play();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not preview this voice right now.');
    } finally {
      setPreviewingId(null);
    }
  };

  const handleBrowseMore = async () => {
    if (loadingMore) return;
    setLoadingMore(true);
    try {
      const extra = await fetchMoreEnglishVoices();
      setVoices((prev) => {
        const ids = new Set(prev.map((v) => v.id));
        return [...prev, ...extra.filter((v) => !ids.has(v.id))];
      });
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Additional voices require an internet connection.');
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="details-dialog" role="dialog" aria-modal="true" aria-label="Listening preferences">
        <div className="details-dialog__top">
          <span className="eyebrow">LISTENING PREFERENCES</span>
          <button className="icon-button" onClick={onClose} aria-label="Close listening preferences">
            <X size={19} />
          </button>
        </div>

        <div style={{ display: 'grid', gap: 18, marginTop: 12 }}>
          <div style={{ display: 'grid', gap: 8 }}>
            <strong style={{ fontSize: 13 }}>Narration voice</strong>
            <span style={{ fontSize: 12, color: 'var(--muted-dark)' }}>
              Applies to newly prepared chapters. Existing saved audio keeps its original voice.
            </span>
            <div className="voice-option-list">
              {voices.map((voice) => {
                const isSelected = selectedVoice === voice.id;
                return (
                  <div key={voice.id} className={`voice-option-card ${isSelected ? 'is-selected' : ''}`}>
                    <button
                      style={{ border: 0, background: 'none', textAlign: 'left', cursor: 'pointer', padding: 0, minWidth: 0 }}
                      onClick={() => onSelectVoice(voice.id)}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <strong style={{ fontSize: 13 }}>{voice.name}</strong>
                        <span style={{ fontSize: 10, color: 'var(--muted-dark)' }}>· {voice.locale}</span>
                        {isSelected && <Check size={14} style={{ color: 'var(--brass)' }} />}
                      </div>
                      <p style={{ margin: '3px 0 0', fontSize: 11, color: 'var(--muted-dark)' }}>{voice.description}</p>
                    </button>
                    <button
                      className="button button--secondary"
                      style={{ minHeight: 32, padding: '0 10px', fontSize: 11 }}
                      onClick={() => void handlePreview(voice.id)}
                      disabled={Boolean(previewingId)}
                    >
                      {previewingId === voice.id ? <LoaderCircle size={13} className="pdf-import-spinner" /> : <Volume2 size={13} />}
                      <span>{previewingId === voice.id ? 'Preparing…' : 'Preview'}</span>
                    </button>
                  </div>
                );
              })}
            </div>
            {voices.length <= CURATED_ENGLISH_VOICES.length && (
              <button className="text-button" onClick={() => void handleBrowseMore()} disabled={loadingMore} style={{ justifySelf: 'start' }}>
                {loadingMore ? 'Loading more voices…' : 'Browse more English voices'}
              </button>
            )}
          </div>

          <div style={{ display: 'grid', gap: 8 }}>
            <strong style={{ fontSize: 13 }}>Listening performance</strong>
            <div className="pdf-reader__segmented">
              <button className={performanceMode === 'recommended' ? 'is-active' : ''} onClick={() => onChangePerformance('recommended')}>
                Recommended
              </button>
              <button className={performanceMode === 'speed' ? 'is-active' : ''} onClick={() => onChangePerformance('speed')}>
                Prioritize speed
              </button>
              <button className={performanceMode === 'battery' ? 'is-active' : ''} onClick={() => onChangePerformance('battery')}>
                Battery friendly
              </button>
            </div>
            <p style={{ margin: 0, fontSize: 11, color: 'var(--muted-dark)' }}>
              {performanceMode === 'recommended'
                ? 'Automatically chooses the best reliable balance for this device.'
                : performanceMode === 'speed'
                  ? 'Uses the fastest available processing on this device when supported.'
                  : 'Uses a lighter, battery-conscious pace even if narration takes a little longer.'}
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
