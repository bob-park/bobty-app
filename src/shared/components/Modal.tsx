import { useEffect, useId, useRef } from 'react';

interface ModalProps {
  title: string;
  children?: React.ReactNode;
  /** The buttons. `data-autofocus` marks the one that gets the focus. */
  actions: React.ReactNode;
  onSubmit?: () => void;
  onClose: () => void;
}

/** The shell of a modal question. Render it only while open. */
export default function Modal({ title, children, actions, onSubmit, onClose }: ModalProps) {
  // ref
  const dialog = useRef<HTMLDialogElement>(null);

  // hooks
  const titleId = useId();

  // useEffect
  useEffect(() => {
    dialog.current?.showModal();
    dialog.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
  }, []);

  // handle
  const handleSubmit = (e: React.SyntheticEvent) => {
    e.preventDefault();
    onSubmit?.();
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      className="border-base-300 bg-card text-base-content m-auto w-100 max-w-[90vw] rounded-2xl border p-5 shadow-xl backdrop:bg-black/40"
      onClose={onClose}
    >
      <form className="flex flex-col gap-3" onSubmit={handleSubmit}>
        <h2 id={titleId} className="text-[15px] font-semibold break-words">
          {title}
        </h2>
        {children && <div className="text-muted break-words">{children}</div>}
        <div className="mt-2 flex flex-wrap justify-end gap-2">{actions}</div>
      </form>
    </dialog>
  );
}
