// CHANGED: Use non-button backdrop div (so browser Auto Dark Mode never turns scrim opaque) and center handle bar
export default function BottomSheet({ open, onClose, labelledBy, children }) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-center" role="dialog" aria-modal="true" aria-labelledby={labelledBy}>
      <div aria-hidden="true" onClick={onClose} className="absolute inset-0 bg-black/40" />
      <div className="relative mt-auto flex w-full max-w-[375px] flex-col gap-3 rounded-t-[28px] bg-hub-surface px-4 pt-2.5 pb-[18px] shadow-hub-sheet">
        <span className="mx-auto h-1 w-10 shrink-0 rounded-full bg-hub-border" />
        {children}
      </div>
    </div>
  );
}

export function Modal({ open, onClose, labelledBy, children }) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center px-9" role="dialog" aria-modal="true" aria-labelledby={labelledBy}>
      <div aria-hidden="true" onClick={onClose} className="absolute inset-0 bg-black/40" />
      <div className="relative flex w-full max-w-[300px] flex-col gap-4 rounded-3xl bg-hub-surface p-6 shadow-hub-card">{children}</div>
    </div>
  );
}
