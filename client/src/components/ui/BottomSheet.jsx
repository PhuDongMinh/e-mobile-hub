export default function BottomSheet({ open, onClose, labelledBy, children }) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-center" role="dialog" aria-modal="true" aria-labelledby={labelledBy}>
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 cursor-default bg-hub-ink/40" />
      <div className="relative mt-auto flex w-full max-w-[375px] flex-col gap-3 rounded-t-[28px] bg-hub-surface px-4 pt-2.5 pb-[18px]">
        <span className="h-1 w-10 shrink-0 rounded-sm bg-hub-border" />
        {children}
      </div>
    </div>
  );
}

export function Modal({ open, onClose, labelledBy, children }) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center px-9" role="dialog" aria-modal="true" aria-labelledby={labelledBy}>
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 cursor-default bg-hub-ink/40" />
      <div className="relative flex w-full max-w-[300px] flex-col gap-4 rounded-3xl bg-hub-surface p-6">{children}</div>
    </div>
  );
}
