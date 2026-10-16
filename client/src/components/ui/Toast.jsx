import statusDotDanger from '../../assets/figma/status-dot-danger.svg';

export default function Toast({ children }) {
  return (
    <div role="alert" className="flex w-full items-center gap-2.5 rounded-xl bg-hub-ink px-4 py-3">
      <img src={statusDotDanger} alt="" width="10" height="10" className="shrink-0" />
      <p className="flex-1 text-sm leading-[1.4] font-medium text-hub-surface">{children}</p>
    </div>
  );
}
