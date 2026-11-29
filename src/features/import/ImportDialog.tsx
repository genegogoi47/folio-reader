import { useRef, useState } from 'react';
import { AlertCircle, FileText, FileUp, X } from 'lucide-react';

const ACCEPTED = '.pdf,.epub,.txt,application/pdf,application/epub+zip,text/plain';

type Props = { open: boolean; onClose: () => void };

export function ImportDialog({ open, onClose }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [selected, setSelected] = useState<File | null>(null);

  if (!open) return null;

  const handleFile = (file?: File) => {
    if (!file) return;
    setSelected(file);
  };

  const close = () => {
    setSelected(null);
    onClose();
  };

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
      <section className="import-dialog" role="dialog" aria-modal="true" aria-labelledby="import-title">
        <button className="icon-button modal-close" onClick={close} aria-label="Close import dialog"><X size={19} /></button>
        <div className="dialog-symbol"><FileUp size={25} strokeWidth={1.6} /></div>
        <p className="eyebrow">MAKE IT YOURS</p>
        <h2 id="import-title">Bring a book in.</h2>
        <p className="dialog-copy">Choose a PDF, EPUB or text file from your device. Your books will live in your personal library.</p>
        <input ref={inputRef} type="file" accept={ACCEPTED} className="visually-hidden" onChange={(event) => handleFile(event.target.files?.[0])} />
        <button className="file-pick-button" onClick={() => inputRef.current?.click()}>
          <FileText size={18} />
          <span>{selected ? 'Choose a different file' : 'Browse files'}</span>
        </button>
        {selected && (
          <div className="selected-file">
            <FileText size={18} />
            <div><strong>{selected.name}</strong><span>{(selected.size / (1024 * 1024)).toFixed(2)} MB · Selected locally</span></div>
          </div>
        )}
        <div className="prototype-notice">
          <AlertCircle size={16} />
          <p><strong>Import preview only.</strong> This foundation lets you choose a file, but PDF/EPUB extraction and local saving are the next development milestone. Nothing is uploaded or stored yet.</p>
        </div>
        <div className="dialog-footer"><span>PDF · EPUB · TXT</span><button className="text-button" onClick={close}>Done</button></div>
      </section>
    </div>
  );
}
