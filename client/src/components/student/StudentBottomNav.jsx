import { NavLink, useLocation } from 'react-router-dom';
import { unreadCount, useStoreVersion } from '../../services/studentStore.js';
import Icon from '../ui/Icon.jsx';

// `match` decides which tab is lit for a path (Figma: forms opened from Explore keep Explore lit,
// booking/session screens belong to Reservations, My reports belongs to Profile).
const ITEMS = [
  {
    label: 'Explore',
    icon: 'explore',
    to: '/student/search',
    match: /^\/student\/(search|hub|vehicle|result|parking\/?$|charging\/?$|incidents\/?$)/,
  },
  {
    label: 'Reservations',
    icon: 'reservations',
    to: '/student/reservations',
    match: /^\/student\/(reservations|parking\/.+|charging\/.+)/,
  },
  { label: 'Trip', icon: 'trip', to: '/student/trip', match: /^\/student\/(trip|pickup)/ },
  { label: 'Notifications', icon: 'activity', to: '/student/notifications', match: /^\/student\/notifications/ },
  { label: 'Profile', icon: 'profile', to: '/student/profile', match: /^\/student\/(profile|incidents\/reports)/ },
];

export default function StudentBottomNav() {
  const { pathname } = useLocation();
  useStoreVersion();
  const unread = unreadCount();

  return (
    <nav className="flex h-16 shrink-0 items-center justify-between border-t border-hub-border bg-hub-surface px-2">
      {ITEMS.map((item) => {
        const active = item.match.test(pathname);
        const badge = item.label === 'Notifications' && unread > 0;
        return (
          <NavLink
            key={item.label}
            to={item.to}
            aria-label={badge ? `${item.label}, ${unread} unread` : undefined}
            className={`relative flex flex-col items-center justify-center gap-0.5 px-2 pt-1.5 pb-1 ${
              active ? 'text-hub-primary-active' : 'text-hub-icon-inactive'
            }`}
          >
            <Icon name={item.icon} size={22} />
            {badge && <span className="absolute top-1 right-3 size-2 rounded-full bg-hub-unavailable" />}
            <span className="text-[10px] font-medium whitespace-nowrap">{item.label}</span>
          </NavLink>
        );
      })}
    </nav>
  );
}
