import { useEffect, useMemo, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
// ADDED: Use real Socket.IO connection state & accelerated clock badge instead of static "synced 4s ago"
import { useSocketConnected } from '../../app/providers/SocketProvider.jsx';
import { logout } from '../../services/authService.js';
import { useSimClock } from '../../services/clockService.js';
import SoIcon from './SoIcon.jsx';

function LogoutSvg() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <polyline points="16 17 21 12 16 7" />
      <line x1="21" y1="12" x2="9" y2="12" />
    </svg>
  );
}

/**
 * Sidebar + topbar shared by the SO, HO and MT workspaces (Figma "Sidebar SO/HO/MT" + "Topbar").
 * `nav` is a list of groups; a group without `group` renders without a caption.
 */
// CHANGED: Support live top-bar search via `searchItems` prop + `/` keyboard shortcut
export default function RoleShell({ role, identity, nav, scope, searchPlaceholder, searchItems = [], user, notifications }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const socketConnected = useSocketConnected();
  const simClock = useSimClock(1000);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const searchRef = useRef(null);
  const items = nav.flatMap((g) => g.items);
  const title = items.find((i) => pathname.startsWith(i.to))?.label ?? role;
  const unread = notifications?.items.filter((n) => n.unread).length ?? 0;

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === 'Escape' && document.activeElement === searchRef.current) {
        setSearchFocused(false);
        searchRef.current?.blur();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return searchItems
      .filter((item) => `${item.title} ${item.subtitle ?? ''} ${item.keywords ?? ''}`.toLowerCase().includes(q))
      .slice(0, 8);
  }, [query, searchItems]);

  const handleLogout = () => {
    logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="flex h-screen bg-so-base font-body text-so-text">
      <aside className="flex w-[232px] shrink-0 flex-col gap-6 bg-so-inverse px-3 pt-5 pb-4">
        <div className="flex items-center gap-2.5 pl-2">
          <span className="rounded-so-sm bg-so-accent p-1 text-so-inverse">
            <SoIcon name="bike" size={20} />
          </span>
          <div className="whitespace-nowrap">
            <p className="font-display text-base leading-6 font-bold tracking-[-0.1px] text-white">SEMH</p>
            <p className="text-xs leading-4 text-so-inverse-muted">{role}</p>
          </div>
        </div>

        {identity && (
          <div className="flex flex-col gap-0.5 rounded-so-md bg-so-inverse-raised px-3 py-2.5">
            <p className="flex items-center gap-1.5 text-[11px] leading-4 font-semibold tracking-[0.6px] text-white">
              <span className="text-so-accent">
                <SoIcon name={identity.icon} size={14} />
              </span>
              {identity.code}
            </p>
            <p className="text-[13px] leading-5 font-medium text-white">{identity.name}</p>
            <p className="text-xs leading-4 text-so-inverse-muted">{identity.detail}</p>
          </div>
        )}

        <nav className="flex flex-col gap-5">
          {nav.map(({ group, items: groupItems }, gi) => (
            <div key={group ?? gi} className="flex flex-col gap-0.5">
              {group && <p className="pb-1.5 pl-3 text-[11px] leading-4 font-semibold tracking-[0.6px] text-so-inverse-muted">{group}</p>}
              {groupItems.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    `relative flex h-9 items-center gap-2.5 rounded-so-md pr-2.5 pl-3 text-[13px] leading-5 ${
                      isActive ? 'bg-so-inverse-raised font-medium text-white' : 'text-so-inverse-muted hover:bg-so-inverse-raised/60'
                    }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      {isActive && <span className="absolute top-2 left-0 h-5 w-[3px] rounded-[2px] bg-so-accent" />}
                      <SoIcon name={item.icon} />
                      <span className="flex-1">{item.label}</span>
                      {item.count > 0 && <span className="rounded-full bg-so-danger px-1.5 py-px text-xs leading-4 font-semibold text-white">{item.count}</span>}
                    </>
                  )}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>

        <span className="flex-1" />
        {user && (
          // CHANGED: Add Log out button in sidebar footer for Hub Operator & Maintenance
          <div className="flex items-center gap-2 border-t border-so-inverse-border pt-3 pl-2">
            <span className="rounded-full bg-so-inverse-raised p-1.5 text-so-inverse-muted">
              <SoIcon name="user-round" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] leading-5 font-medium text-white">{user.name}</p>
              <p className="truncate text-xs leading-4 text-so-inverse-muted">{user.detail}</p>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              title="Log out"
              aria-label="Log out"
              className="shrink-0 rounded-so-md p-1.5 text-so-inverse-muted transition-colors hover:bg-so-inverse-raised hover:text-white"
            >
              <LogoutSvg />
            </button>
          </div>
        )}
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="relative flex h-14 shrink-0 items-center gap-4 border-b border-so-border bg-white px-6">
          <span className="flex items-center gap-1.5 rounded-so-sm bg-so-inverse px-2.5 py-1">
            <span className="size-1.5 rounded-full bg-so-accent" />
            <span className="text-[11px] leading-4 font-semibold tracking-[0.6px] text-white">{scope.code}</span>
            {scope.label && <span className="text-xs leading-4 text-so-inverse-muted">{scope.label}</span>}
          </span>
          <h1 className="text-sm leading-5 font-semibold">{title}</h1>
          <span className="flex-1" />
          {/* CHANGED: Show real Socket.IO status + live simulation clock badge when speed > 1x */}
          <span className="flex items-center gap-1.5 text-xs text-so-text-secondary">
            <span className={`size-2 rounded-full ${socketConnected ? 'bg-so-available' : 'bg-so-warning'}`} />
            {socketConnected ? 'Live' : 'Syncing'}
          </span>
          {simClock.speed > 1 && (
            <span className="flex items-center gap-1 rounded-so-sm border border-so-warning/40 bg-so-warning-bg px-2 py-0.5 font-mono text-xs font-semibold text-so-warning tabular-nums">
              {simClock.timeLabel} · {simClock.speed}x
            </span>
          )}
          {/* CHANGED: Wire interactive search input + instant results dropdown */}
          <div className="relative">
            <label className="flex h-8 w-[280px] items-center gap-2 rounded-so-md border border-so-border bg-so-base px-2.5 text-[13px] text-so-text-muted focus-within:border-so-text">
              <SoIcon name="search" />
              <input
                ref={searchRef}
                value={query}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => setTimeout(() => setSearchFocused(false), 150)}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchPlaceholder}
                className="min-w-0 flex-1 bg-transparent text-so-text outline-none placeholder:text-so-text-muted"
              />
              {query ? (
                <button type="button" onClick={() => setQuery('')} className="text-xs text-so-text-muted hover:text-so-text">
                  ×
                </button>
              ) : (
                <span className="text-xs">/</span>
              )}
            </label>
            {searchFocused && query.trim() && (
              <div className="absolute top-10 right-0 z-[1000] max-h-[340px] w-[320px] overflow-auto rounded-so-lg border border-so-border bg-white shadow-2xl">
                {searchResults.length === 0 ? (
                  <p className="px-3.5 py-4 text-center text-xs text-so-text-muted">No matches for “{query.trim()}”.</p>
                ) : (
                  searchResults.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setQuery('');
                        setSearchFocused(false);
                        navigate(r.to);
                      }}
                      className="flex w-full items-center gap-2.5 border-b border-so-border px-3.5 py-2 text-left last:border-0 hover:bg-so-base"
                    >
                      <span className="rounded bg-so-subtle px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-so-text-secondary uppercase">{r.kind}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-medium text-so-text">{r.title}</span>
                        {r.subtitle && <span className="block truncate text-xs text-so-text-secondary">{r.subtitle}</span>}
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
          <button type="button" aria-label="Notifications" onClick={() => setOpen((v) => !v)} className="relative rounded-so-md p-1.5 text-so-text-secondary hover:bg-so-base">
            <SoIcon name="bell" size={18} />
            {unread > 0 && <span className="absolute top-1 right-1 size-2 rounded-full border border-white bg-so-danger" />}
          </button>
          {open && notifications && <NotificationPanel {...notifications} onClose={() => setOpen(false)} />}
        </header>
        <main className="min-h-0 flex-1 overflow-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

function NotificationPanel({ items, footer, onMarkAll, onOpen, onClose }) {
  return (
    <>
      <button type="button" aria-label="Close notifications" className="fixed inset-0 z-[900] cursor-default bg-so-inverse/20" onClick={onClose} />
      <div className="absolute top-12 right-4 z-[1000] w-[380px] overflow-hidden rounded-so-lg border border-so-border bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-so-border px-4 py-3">
          <p className="font-display text-base leading-6 font-bold tracking-[-0.1px]">Notifications</p>
          <button type="button" onClick={onMarkAll} className="text-[13px] font-medium text-so-primary">
            Mark all read
          </button>
        </div>
        {items.map((n) => (
          <button
            key={n.id}
            type="button"
            onClick={() => {
              onOpen?.(n);
              onClose();
            }}
            className={`flex w-full gap-3 border-b border-so-border px-4 py-2.5 text-left last:border-0 hover:bg-so-base ${n.unread ? 'bg-so-available-bg/40' : ''}`}
          >
            <span className={`mt-1.5 size-2 shrink-0 rounded-full ${n.unread ? 'bg-so-primary' : 'bg-transparent'}`} />
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] leading-5 font-medium">{n.title}</span>
              <span className="block text-xs leading-4 text-so-text-secondary">{n.body}</span>
            </span>
            <span className="shrink-0 text-xs text-so-text-muted">{n.at}</span>
          </button>
        ))}
        {footer && <p className="px-4 py-2.5 text-xs text-so-text-muted">{footer}</p>}
      </div>
    </>
  );
}
