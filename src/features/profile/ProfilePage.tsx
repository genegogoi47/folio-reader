import { useEffect, useRef, useState } from 'react';
import { Download, HardDrive, ShieldCheck, Upload } from 'lucide-react';
import { exportFullLibraryZip, restoreLibraryFromZip } from '../../core/storage/backup';
import type { Book } from '../../types/book';
import '../../styles/listen.css';

type Props = {
  books: Book[];
  onRestored: (restoredBooks: Book[]) => void;
  onToast: (message: string) => void;
};

export function ProfilePage({ books, onRestored, onToast }: Props) {
  const [usageMb, setUsageMb] = useState<string>('Checking…');
  const [quotaMb, setQuotaMb] = useState<string>('—');
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if ('storage' in navigator) {
      void navigator.storage.estimate().then((est) => {
        setUsageMb(((est.usage ?? 0) / (1024 * 1024)).toFixed(2));
        setQuotaMb(((est.quota ?? 0) / (1024 * 1024)).toFixed(0));
      }).catch(() => undefined);
      if (navigator.storage.persisted) {
        void navigator.storage.persisted().then(setPersisted).catch(() => undefined);
      }
    }
  }, []);

  const requestPersistence = async () => {
    if (!navigator.storage?.persist) {
      onToast('Persistent storage API is not supported in this browser.');
      return;
    }
    const granted = await navigator.storage.persist();
    setPersisted(granted);
    onToast(granted ? 'Persistent local storage granted.' : 'Browser kept best-effort storage.');
  };

  const handleFullBackup = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const zipBlob = await exportFullLibraryZip();
      const url = URL.createObjectURL(zipBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `folio-full-backup-${new Date().toISOString().slice(0, 10)}.zip`;
      a.click();
      URL.revokeObjectURL(url);
      onToast('Exported full library backup archive (.zip).');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Backup export failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreFile = async (file?: File) => {
    if (!file || busy) return;
    setBusy(true);
    try {
      const summary = await restoreLibraryFromZip(file);
      if (summary.restoredBooks.length > 0) {
        onRestored(summary.restoredBooks);
      }
      onToast(
        `Restored ${summary.addedBooks} books (${summary.skippedBooks} already present), ${summary.addedAnnotations} notes/bookmarks, and ${summary.addedAudio} audio tracks.`,
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Backup restore failed.');
    } finally {
      setBusy(false);
    }
  };

  const importedCount = books.filter((b) => b.isImported).length;

  return (
    <div className="profile-page">
      <header className="page-header">
        <div>
          <p className="eyebrow">YOUR FOLIO</p>
          <h1>Your reading, <em>your rhythm.</em></h1>
          <p className="page-subtitle">Local storage, offline persistence, and full archive backup &amp; restore.</p>
        </div>
      </header>

      <div className="profile-grid">
        <section className="profile-card">
          <span className="eyebrow">DEVICE STORAGE</span>
          <h3><HardDrive size={16} style={{ verticalAlign: '-2px', marginRight: 6 }} /> Local IndexedDB Quota</h3>
          <p style={{ margin: 0, fontSize: 13, color: 'var(--muted-dark)' }}>
            Using <strong>{usageMb} MB</strong> of <strong>{quotaMb} MB</strong> available browser storage across <strong>{importedCount}</strong> imported books.
          </p>
          <p style={{ margin: 0, fontSize: 12, color: 'var(--muted-dark)' }}>
            Persistence status: <strong>{persisted === null ? 'Unknown' : persisted ? 'Protected (Persistent)' : 'Best-effort'}</strong>
          </p>
          <button className="button button--secondary" onClick={() => void requestPersistence()}>
            <ShieldCheck size={15} /> Request persistent storage
          </button>
        </section>

        <section className="profile-card">
          <span className="eyebrow">FULL ARCHIVE BACKUP &amp; RESTORE</span>
          <h3>Preserve Your Entire Library</h3>
          <p style={{ margin: 0, fontSize: 13, color: 'var(--muted-dark)' }}>
            Exports original PDF/EPUB/TXT files, covers, reading progress, bookmarks, notes, and saved MP3 audio into a single ZIP archive. Restore skips duplicates without overwriting existing books.
          </p>
          <input
            ref={fileRef}
            type="file"
            accept=".zip,application/zip"
            className="visually-hidden"
            onChange={(e) => {
              void handleRestoreFile(e.target.files?.[0]);
              e.currentTarget.value = '';
            }}
          />
          <div className="listen-controls-row">
            <button className="button button--primary" onClick={() => void handleFullBackup()} disabled={busy}>
              <Download size={15} /> {busy ? 'Working…' : 'Export full backup (.zip)'}
            </button>
            <button className="button button--secondary" onClick={() => fileRef.current?.click()} disabled={busy}>
              <Upload size={15} /> Restore from backup
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
