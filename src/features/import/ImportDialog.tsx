import { useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, FileText, FileUp, LoaderCircle, X } from 'lucide-react';
import type { PdfImportProgress } from '../../core/pdf/pdfImport';
import type { Book } from '../../types/book';

const ACCEPTED = '.pdf,application/pdf,.epub,application/epub+zip,.txt,text/plain';

type Props = {
  open: boolean;
  onClose: () => void;
  onImported: (book: Book) => void;
};

export function ImportDialog({ open, onClose, onImported }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [selected, setSelected] = useState<File | null>(null);
  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState<PdfImportProgress | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  if (!open) return null;

  const handleFile = (file?: File) => {
    if (!file) return;
    setError('');
    setSuccess('');
    const lower = file.name.toLowerCase();
    const isSupported =
      lower.endsWith('.pdf') || file.type === 'application/pdf' ||
      lower.endsWith('.epub') || file.type === 'application/epub+zip' ||
      lower.endsWith('.txt') || file.type === 'text/plain';
    if (!isSupported) {
      setSelected(null);
      setError('Please choose a PDF, EPUB, or TXT file.');
      return;
    }
    setSelected(file);
    setProgress(null);
  };

  const close = () => {
    if (processing) return;
    setSelected(null);
    setProgress(null);
    setError('');
    setSuccess('');
    onClose();
  };

  const startImport = async () => {
    if (!selected || processing) return;
    setProcessing(true);
    setError('');
    setSuccess('');
    try {
      const lower = selected.name.toLowerCase();
      let book: Book;
      if (lower.endsWith('.epub') || selected.type === 'application/epub+zip') {
        const { importEpubFile } = await import('../../core/epub/epubImport');
        book = await importEpubFile(selected, setProgress);
      } else if (lower.endsWith('.txt') || selected.type === 'text/plain') {
        const { importTxtFile } = await import('../../core/documents/txtImport');
        book = await importTxtFile(selected, setProgress);
      } else {
        const { importPdfFile } = await import('../../core/pdf/pdfImport');
        book = await importPdfFile(selected, setProgress);
      }
      setSuccess(`“${book.title}” has been added to your library.`);
      onImported(book);
      setSelected(null);
      setProgress(null);
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : 'We could not import this PDF.');
    } finally {
      setProcessing(false);
    }
  };

  const progressPercent = progress?.phase === 'extracting' && progress.total > 0
    ? Math.round(8 + (progress.completed / progress.total) * 84)
    : progress?.phase === 'saving' ? 96
      : progress?.phase === 'cover' ? 8 : 3;

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
      <section className="import-dialog" role="dialog" aria-modal="true" aria-labelledby="import-title" aria-busy={processing}>
        <button className="icon-button modal-close" onClick={close} aria-label="Close import dialog" disabled={processing}><X size={19} /></button>
        <div className="dialog-symbol"><FileUp size={25} strokeWidth={1.6} /></div>
        <p className="eyebrow">MAKE IT YOURS</p>
        <h2 id="import-title">Bring a book in.</h2>
        <p className="dialog-copy">Choose a PDF, EPUB, or TXT from your device. Folio will identify the book, preserve its cover, extract available text and save the original file locally.</p>
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPTED}
          className="visually-hidden"
          disabled={processing}
          onChange={(event) => {
            handleFile(event.target.files?.[0]);
            event.currentTarget.value = '';
          }}
        />
        <button className="file-pick-button" onClick={() => inputRef.current?.click()} disabled={processing}>
          <FileText size={18} />
          <span>{selected ? 'Choose a different file' : 'Browse PDF, EPUB or TXT files'}</span>
        </button>
        {selected && (
          <div className="selected-file">
            <FileText size={18} />
            <div><strong>{selected.name}</strong><span>{(selected.size / (1024 * 1024)).toFixed(2)} MB · Stays on this device</span></div>
          </div>
        )}
        {processing && progress && (
          <div className="pdf-import-progress" aria-live="polite">
            <div className="pdf-import-progress__heading">
              <LoaderCircle size={16} className="pdf-import-spinner" />
              <strong>{progress.message}</strong>
              {progress.phase === 'extracting' && <span>{progressPercent}%</span>}
            </div>
            <div className="pdf-import-progress__track"><span style={{ width: `${progressPercent}%` }} /></div>
            <p>Your book is being processed locally. Keep Folio open until the import finishes.</p>
          </div>
        )}
        {error && <div className="pdf-import-message pdf-import-message--error" role="alert"><AlertCircle size={16} /><span>{error}</span></div>}
        {success && <div className="pdf-import-message pdf-import-message--success" role="status"><CheckCircle2 size={16} /><span>{success}</span></div>}
        <div className="prototype-notice">
          <AlertCircle size={16} />
          <p><strong>PDF, EPUB, and TXT import are active.</strong> Your books, cover artwork, and extracted text are saved locally in this browser.</p>
        </div>
        <div className="dialog-footer"><span>PDF · EPUB · TXT · LOCAL</span>
          {selected && !success
            ? <button className="button button--primary pdf-import-action" onClick={startImport} disabled={processing}>{processing ? 'Preparing…' : 'Import book'}</button>
            : <button className="text-button" onClick={close} disabled={processing}>Done</button>}
        </div>
      </section>
    </div>
  );
}
