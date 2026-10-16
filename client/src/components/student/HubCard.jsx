import Button from '../ui/Button.jsx';
import Icon from '../ui/Icon.jsx';

export default function HubCard({ name, distance, resources, updated, ctaLabel, selected, onSelect, onCta }) {
  return (
    <article
      onClick={onSelect}
      aria-current={selected || undefined}
      className="flex w-full cursor-pointer flex-col gap-2.5 rounded-[20px] border border-hub-border bg-hub-surface p-3.5"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="truncate text-[15px] font-medium text-hub-ink">{name}</h3>
        {distance && <span className="shrink-0 text-xs text-hub-ink-subtle">{distance}</span>}
      </div>
      <ul className="flex flex-wrap gap-x-3.5 gap-y-1">
        {resources.map((r) => (
          <li key={r.label} className="flex items-center gap-1 text-xs leading-[1.3] font-medium text-hub-ink">
            <Icon name={r.icon} size={14} />
            {r.label}
          </li>
        ))}
      </ul>
      <div className="flex items-center justify-between gap-2">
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
    </article>
  );
}
