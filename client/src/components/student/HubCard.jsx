import Button from '../ui/Button.jsx';
import Icon from '../ui/Icon.jsx';

export default function HubCard({
  name,
  distance,
  resources = [],
  updated = 'Updated just now',
  ctaLabel,
  selected = false,
  expanded = selected,
  onSelect,
  onCta,
}) {
  const previewResource = resources[0] ?? null;

  return (
    <article
      onClick={onSelect}
      aria-current={selected || undefined}
      aria-expanded={expanded}
      className={`flex w-full cursor-pointer flex-col rounded-[20px] border p-3.5 transition-colors duration-200 ${
        selected ? 'border-hub-primary-deep bg-[#f6fdf5]' : 'border-hub-border bg-hub-surface'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <h3 className="truncate text-[15px] font-medium text-hub-ink">{name}</h3>
          {!expanded && previewResource && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-hub-map px-2 py-0.5 text-[11px] font-medium text-hub-ink-muted">
              <Icon name={previewResource.icon} size={12} />
              {previewResource.label}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {distance && <span className="text-xs font-medium text-hub-ink-subtle">{distance}</span>}
          <span
            aria-hidden="true"
            className={`text-xs text-hub-ink-muted transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`}
          >
            ▾
          </span>
        </div>
      </div>

      <div
        className={`grid transition-[grid-template-rows,opacity,margin] duration-200 ease-out ${
          expanded ? 'mt-2.5 grid-rows-[1fr] opacity-100' : 'mt-0 grid-rows-[0fr] opacity-0'
        }`}
      >
        <div className="overflow-hidden">
          <ul className="flex flex-wrap gap-x-3.5 gap-y-1">
            {resources.map((r) => (
              <li key={r.label} className="flex items-center gap-1 text-xs leading-[1.3] font-medium text-hub-ink">
                <Icon name={r.icon} size={14} />
                {r.label}
              </li>
            ))}
          </ul>
          <div className="mt-2.5 flex items-center justify-between gap-2">
            <span className="text-xs leading-[1.3] font-medium text-hub-icon-inactive">{updated}</span>
            <Button
              size="sm"
              variant={selected ? 'primary' : 'secondary'}
              onClick={(e) => {
                e.stopPropagation();
                onCta();
              }}
            >
              {ctaLabel}
            </Button>
          </div>
        </div>
      </div>
    </article>
  );
}
