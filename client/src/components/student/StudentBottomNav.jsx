import { NavLink, useLocation } from 'react-router-dom';
import Icon from '../ui/Icon.jsx';

const ITEMS = [
  { label: 'Explore', icon: 'explore', to: '/student/search', match: ['/student/search', '/student/hub', '/student/vehicle'] },
  { label: 'Reservations', icon: 'reservations', to: '/student/reservations', match: ['/student/reservations'] },
  { label: 'Trip', icon: 'trip', to: '/student/trip', match: ['/student/trip', '/student/pickup'] },
  { label: 'Notifications', icon: 'activity' },
  { label: 'Profile', icon: 'profile' },
];

function NavContent({ item }) {
  return (
    <>
      <Icon name={item.icon} size={22} />
      <span className="text-[10px] font-medium whitespace-nowrap">{item.label}</span>
    </>
  );
}

export default function StudentBottomNav() {
  const { pathname } = useLocation();
  const itemClass = 'flex flex-col items-center justify-center gap-0.5 px-2 pt-1.5 pb-1';

  return (
    <nav className="flex h-16 shrink-0 items-center justify-between border-t border-hub-border bg-hub-surface px-2">
      {ITEMS.map((item) => {
        if (!item.to) {
          return (
            <span key={item.label} aria-disabled="true" className={`${itemClass} text-hub-icon-inactive`}>
              <NavContent item={item} />
            </span>
          );
        }
        const active = item.match.some((prefix) => pathname.startsWith(prefix));
        return (
          <NavLink
            key={item.label}
            to={item.to}
            className={`${itemClass} ${active ? 'text-hub-primary-active' : 'text-hub-icon-inactive'}`}
          >
            <NavContent item={item} />
          </NavLink>
        );
      })}
    </nav>
  );
}
