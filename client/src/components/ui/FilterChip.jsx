import Icon from './Icon.jsx';

export default function FilterChip({ active = false, icon, className = '', children, ...props }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      className={`flex shrink-0 cursor-pointer items-center gap-1 rounded-full px-3 py-2 text-[13px] font-medium whitespace-nowrap text-hub-ink ${
        active ? 'bg-hub-primary' : 'border border-hub-border bg-hub-surface active:bg-hub-map'
      } ${className}`}
      {...props}
    >
      {icon && <Icon name={icon} size={14} />}
      {children}
    </button>
  );
}
