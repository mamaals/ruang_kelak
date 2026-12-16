'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';

export function CapsuleDialog({ title, description, confirmDelete, showClose, busy, children, onClose }: {
  title: string;
  description?: string;
  confirmDelete?: boolean;
  showClose?: boolean;
  busy?: boolean;
  children: ReactNode;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const current = dialog.current;
    current?.showModal();
    current?.querySelector('input')?.focus();
    return () => current?.close();
  }, []);

  return (
    <dialog ref={dialog} className="capsule-dialog" role={confirmDelete ? 'alertdialog' : 'dialog'}
      aria-modal="true" aria-labelledby={titleId} aria-describedby={description ? descriptionId : undefined}
      onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}
      onClick={event => { if (!busy && event.target === event.currentTarget) onClose(); }}>
      <div className="dialog-content">
        <header className="dialog-heading">
          <h2 id={titleId}>{title}</h2>
          {showClose && <button type="button" className="dialog-close" aria-label="Close dialog" onClick={onClose} disabled={busy}>×</button>}
        </header>
        {description && <p id={descriptionId}>{description}</p>}
        {children}
      </div>
    </dialog>
  );
}
