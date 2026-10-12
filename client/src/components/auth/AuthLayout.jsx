export default function AuthLayout({ title, subtitle, cardOffset = 50, children }) {
  return (
    <div className="min-h-screen bg-hub-surface font-body">
      <div className="bg-hub-map">
        <header className="mx-auto flex h-60 max-w-[375px] flex-col gap-[22px] px-4 pt-8 pb-6">
          <div className="flex h-11 items-center gap-3">
            <div className="flex size-11 shrink-0 items-center justify-center rounded-full bg-hub-primary font-display text-[22px] font-semibold text-hub-ink">
              E
            </div>
            <div className="flex flex-col gap-0.5 text-xs">
              <p className="leading-[1.3] font-medium text-hub-ink">SMART E-MOBILITY HUB</p>
              <p className="text-hub-ink-muted">Student Portal</p>
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <h1 className="font-display text-2xl leading-[1.2] font-semibold text-hub-ink">{title}</h1>
            <p className="text-sm text-hub-ink-muted">{subtitle}</p>
          </div>
        </header>
      </div>
      <main className="mx-auto max-w-[375px] px-4 pb-10" style={{ marginTop: -cardOffset }}>
        <div className="relative flex flex-col gap-3 rounded-3xl bg-hub-surface p-5 shadow-hub-card">{children}</div>
      </main>
    </div>
  );
}

export function CardEyebrow({ children }) {
  return <p className="text-xs leading-[1.3] font-medium text-hub-ink-muted">{children}</p>;
}
