import { useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
// ADDED: Show real-time Socket.IO connection state, live notifications, Logout button & Role Guard
import { useSocketConnected } from '../app/providers/SocketProvider.jsx';
import { APP_ROUTES } from '../app/routes.js';
import SoIcon from '../components/operator/SoIcon.jsx';
import { getSession, HOME_BY_ROLE, logout } from '../services/authService.js';
// ADDED: Simulation clock controls (1x / 2x / 4x / 8x / 16x) in System Operator top bar
import { CLOCK_SPEED_PRESETS, resetClockApi, setClockSpeedApi, useSimClock } from '../services/clockService.js';
import { useNetwork } from '../services/networkService.js';
import { patch, useSoStore } from '../services/soStore.js';

function LogoutSvg() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <polyline points="16 17 21 12 16 7" />
      <line x1="21" y1="12" x2="9" y2="12" />
    </svg>
  );
}

const hm = (iso) => (iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '');

const NAV = [
  {
    group: 'MONITOR',
    items: [
      { to: APP_ROUTES.NETWORK_DASHBOARD, label: 'Network overview', icon: 'layout-dashboard' },
      { to: APP_ROUTES.HUBS, label: 'Hubs & resources', icon: 'building-2' },
    ],
  },
  {
    group: 'OPERATE',
    items: [
      { to: APP_ROUTES.INCIDENT_MANAGEMENT, label: 'Incidents', icon: 'triangle-alert' },
      { to: APP_ROUTES.DISPATCH, label: 'Redistribution', icon: 'arrow-left-right' },
      { to: APP_ROUTES.CHARGING_POLICY, label: 'Smart charging', icon: 'battery-charging' },
    ],
  },
  {
    group: 'ANALYSE',
    items: [
      { to: APP_ROUTES.WHAT_IF, label: 'Simulation', icon: 'flask-conical' },
      { to: APP_ROUTES.AUDIT_LOG, label: 'Audit log', icon: 'scroll-text' },
    ],
  },
];

const TITLES = NAV.flatMap((g) => g.items).map((i) => [i.to, i.label]);

export default function OperatorLayout() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const socketConnected = useSocketConnected();
  const network = useNetwork();
  const store = useSoStore();
  const [notifOpen, setNotifOpen] = useState(false);
  // ADDED: Simulation clock popover state
  const [clockOpen, setClockOpen] = useState(false);
  const [clockBusy, setClockBusy] = useState(false);
  const simClock = useSimClock(1000);
  // ADDED: Live top-bar search state & `/` hotkey for System Operator
  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const searchRef = useRef(null);
  const title = TITLES.find(([prefix]) => pathname.startsWith(prefix))?.[1] ?? 'Operations';
  const session = getSession();
  const sessionUser = session?.user;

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
    const items = [
      ...(network?.hubs ?? []).map((h) => ({
        id: `hub:${h.id}`,
        kind: 'Hub',
        title: `${h.code} · ${h.name}`,
        subtitle: `${h.vehiclesAvailable}/${h.fleet} available · ${h.address ?? ''}`,
        keywords: `${h.id} ${h.operator ?? ''}`,
        to: `${APP_ROUTES.HUB_DETAIL.replace(':id', h.id)}`,
      })),
      ...(network?.vehicles ?? []).map((v) => ({
        id: `veh:${v.id}`,
        kind: 'Vehicle',
        title: v.code || v.id,
        subtitle: `${v.kind ?? 'Vehicle'} · ${v.status} · ${v.battery ?? 0}%`,
        keywords: `${v.hubId ?? ''}`,
        to: v.hubId ? `${APP_ROUTES.HUB_DETAIL.replace(':id', v.hubId)}` : APP_ROUTES.HUBS,
      })),
      ...(store.orders ?? []).map((o) => ({
        id: `ord:${o.code}`,
        kind: 'Order',
        title: o.code,
        subtitle: `${o.fromHubName ?? o.fromId} → ${o.toHubName ?? o.toId} · ${o.status}`,
        keywords: `${o.fromId} ${o.toId} ${o.kind}`,
        to: APP_ROUTES.DISPATCH,
      })),
      ...(network?.incidents ?? []).map((inc) => ({
        id: `inc:${inc.id}`,
        kind: 'Incident',
        title: `${inc.id} · ${inc.title}`,
        subtitle: `${inc.hubId} · ${inc.severity ?? 'MEDIUM'} · ${inc.status}`,
        keywords: `${inc.targetCode ?? ''} ${inc.description ?? ''}`,
        to: APP_ROUTES.INCIDENT_MANAGEMENT,
      })),
    ];
    return items
      .filter((item) => `${item.title} ${item.subtitle ?? ''} ${item.keywords ?? ''}`.toLowerCase().includes(q))
      .slice(0, 8);
  }, [query, network?.hubs, network?.vehicles, network?.incidents, store.orders]);

  // CHANGED: Include RESOLVED/UPDATED incidents (using latest updatedAt/closedAt timestamp) alongside dispatch orders
  const notifications = useMemo(() => {
    const seen = store.soSeen ?? [];
    const items = [];
    for (const inc of network?.incidents ?? []) {
      if (inc.status === 'DISMISSED') continue;
      const id = `inc:${inc.id}:${inc.status}`;
      const statusText = { OPEN: 'Needs triage', ASSIGNED: 'Assigned to maintenance', IN_PROGRESS: 'Repair in progress', RESOLVED: 'Resolved by maintenance', CLOSED: 'Closed' }[inc.status] ?? inc.status;
      const iso = inc.updatedAt || inc.closedAt || inc.reportedAt;
      items.push({
        id,
        title: `${inc.id} · ${inc.title}`,
        body: `${inc.hubId} · ${inc.severity ?? 'MEDIUM'} · ${statusText}`,
        at: hm(iso),
        ts: new Date(iso || 0).getTime(),
        to: APP_ROUTES.INCIDENT_MANAGEMENT,
        unread: !seen.includes(id),
      });
    }
    for (const o of store.orders ?? []) {
      const id = `ord:${o.code}:${o.status}`;
      const statusLabel = { awaiting: 'Awaiting hub', accepted: 'Accepted', transit: 'In transit', completed: 'Completed', partial: 'Partially delivered', rejected: 'Rejected by hub', cancelled: 'Cancelled', closed: 'Closed' }[o.status] ?? o.status;
      items.push({
        id,
        title: `${o.code} · ${statusLabel}`,
        body: `${o.fromHubName ?? o.fromId} → ${o.toHubName ?? o.toId} · ${o.qty} ${o.kind}`,
        at: hm(o.updatedAt || o.createdAt),
        ts: new Date(o.updatedAt || o.createdAt || 0).getTime(),
        to: APP_ROUTES.DISPATCH,
        unread: !seen.includes(id),
      });
    }
    return items.sort((a, b) => b.ts - a.ts).slice(0, 20);
  }, [network?.incidents, store.orders, store.soSeen]);

  const unreadCount = notifications.filter((n) => n.unread).length;
  const markAllRead = () => {
    patch((s) => {
      s.soSeen = [...new Set([...(s.soSeen ?? []), ...notifications.map((n) => n.id)])];
    });
  };
  const handleLogout = () => {
    logout();
    navigate('/login', { replace: true });
  };

  // ADDED: Role Guard — redirect unauthenticated or non-SYSTEM_OPERATOR sessions
  if (!session?.token) {
    return <Navigate to="/login" replace />;
  }
  if (sessionUser?.role && sessionUser.role !== 'SYSTEM_OPERATOR') {
    return <Navigate to={HOME_BY_ROLE[sessionUser.role] ?? '/login'} replace />;
  }

  return (
    // CHANGED: overflow-hidden prevents outer horizontal scrollbar when children animate or resize
    <div className="flex h-screen overflow-hidden bg-so-base font-body text-so-text">
      <aside className="flex w-[220px] shrink-0 flex-col gap-6 bg-so-inverse px-3 pt-5 pb-4 xl:w-[232px]">
        <div className="flex items-center gap-2.5 pl-2">
          <span className="rounded-so-md bg-so-accent p-1 text-so-inverse">
            <SoIcon name="bike" size={20} />
          </span>
          <div className="leading-4 whitespace-nowrap">
            <p className="font-display text-base leading-6 font-bold tracking-[-0.1px] text-white">SEMH</p>
            <p className="text-xs text-so-inverse-muted">System Operator</p>
          </div>
        </div>

        <nav className="flex flex-col gap-5">
          {NAV.map(({ group, items }) => (
            <div key={group} className="flex flex-col gap-0.5">
              <p className="pb-1.5 pl-3 text-[11px] leading-4 font-semibold tracking-[0.6px] text-so-inverse-muted">{group}</p>
              {items.map((item) => (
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
                      {item.label}
                    </>
                  )}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>

        {/* ADDED: Signed-in System Operator footer with Log out button */}
        <span className="flex-1" />
        <div className="flex items-center gap-2 border-t border-so-inverse-border pt-3 pl-2">
          <span className="rounded-full bg-so-inverse-raised p-1.5 text-so-inverse-muted">
            <SoIcon name="user-round" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] leading-5 font-medium text-white">{sessionUser?.fullName || 'System Operator'}</p>
            <p className="truncate text-xs leading-4 text-so-inverse-muted">System Operator · Network</p>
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
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="relative flex h-14 shrink-0 items-center gap-4 border-b border-so-border bg-white px-6">
          <span className="flex items-center gap-1.5 rounded-so-sm bg-so-inverse px-2.5 py-1">
            <span className="size-1.5 rounded-full bg-so-accent" />
            <span className="text-[11px] leading-4 font-semibold tracking-[0.6px] text-white">NETWORK</span>
          </span>
          <h1 className="text-sm leading-5 font-semibold">{title}</h1>
          <span className="flex-1" />
          {/* CHANGED: Reflect actual Socket.IO connection status */}
          <span className="flex items-center gap-1.5 text-xs text-so-text-secondary">
            <span className={`size-2 rounded-full ${socketConnected ? 'bg-so-available' : 'bg-so-warning'}`} />
            {socketConnected ? 'Live' : 'Syncing'}
          </span>
          {/* ADDED: System Simulation Clock pill (1x / 2x / 4x / 8x / 16x + live sim time) */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setClockOpen((v) => !v)}
              title="Simulation clock speed"
              className={`flex h-8 items-center gap-1.5 rounded-so-md border px-2.5 text-xs font-medium transition-colors ${
                simClock.speed > 1
                  ? 'border-so-warning/40 bg-so-warning-bg text-so-warning'
                  : 'border-so-border bg-so-base text-so-text-secondary hover:text-so-text'
              }`}
            >
              <span className="font-mono tabular-nums">{simClock.timeLabel}</span>
              <span className="rounded bg-white/80 px-1 py-px text-[11px] font-semibold">{simClock.speed}x</span>
            </button>
            {clockOpen && (
              <>
                <div aria-hidden="true" className="fixed inset-0 z-[900]" onClick={() => setClockOpen(false)} />
                <div className="absolute top-10 right-0 z-[1000] w-[260px] rounded-so-lg border border-so-border bg-white p-3 shadow-2xl">
                  <div className="flex items-center justify-between pb-2">
                    <p className="text-xs font-semibold text-so-text">Simulation clock</p>
                    <span className="font-mono text-xs text-so-text-secondary tabular-nums">{simClock.timeLabel}</span>
                  </div>
                  <div className="grid grid-cols-5 gap-1">
                    {CLOCK_SPEED_PRESETS.map((spd) => (
                      <button
                        key={spd}
                        type="button"
                        disabled={clockBusy}
                        onClick={async () => {
                          setClockBusy(true);
                          try {
                            await setClockSpeedApi(spd);
                          } finally {
                            setClockBusy(false);
                          }
                        }}
                        className={`h-8 rounded-so-md border text-xs font-semibold transition-colors ${
                          simClock.speed === spd
                            ? 'border-so-text bg-so-inverse text-white'
                            : 'border-so-border bg-so-base text-so-text hover:bg-so-subtle'
                        }`}
                      >
                        {spd}x
                      </button>
                    ))}
                  </div>
                  <div className="mt-2.5 flex items-center justify-between border-t border-so-border pt-2">
                    <span className="text-[11px] text-so-text-muted">Accelerates all backend timers</span>
                    <button
                      type="button"
                      disabled={clockBusy}
                      onClick={async () => {
                        setClockBusy(true);
                        try {
                          await resetClockApi();
                        } finally {
                          setClockBusy(false);
                        }
                      }}
                      className="text-xs font-medium text-so-primary hover:underline"
                    >
                      Reset 1x
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
          {/* CHANGED: Wire interactive search input + instant results dropdown */}
          <div className="relative hidden md:block">
            <label className="flex h-8 w-[200px] items-center gap-2 rounded-so-md border border-so-border bg-so-base px-2.5 text-[13px] text-so-text-muted focus-within:border-so-text xl:w-[280px]">
              <SoIcon name="search" />
              <input
                ref={searchRef}
                value={query}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => setTimeout(() => setSearchFocused(false), 150)}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search hub, vehicle, order ID"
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
              <div className="absolute top-10 right-0 z-[1000] max-h-[340px] w-[340px] overflow-auto rounded-so-lg border border-so-border bg-white shadow-2xl">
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
          {/* CHANGED: Wire System Operator notifications bell + dropdown panel */}
          <button
            type="button"
            aria-label="Notifications"
            onClick={() => setNotifOpen((v) => !v)}
            className="relative rounded-so-md p-1.5 text-so-text-secondary hover:bg-so-base"
          >
            <SoIcon name="bell" size={18} />
            {unreadCount > 0 && <span className="absolute top-1 right-1 size-2 rounded-full border border-white bg-so-danger" />}
          </button>
          {notifOpen && (
            <>
              <div aria-hidden="true" className="fixed inset-0 z-[900] cursor-default bg-so-inverse/20" onClick={() => setNotifOpen(false)} />
              <div className="absolute top-12 right-4 z-[1000] max-h-[420px] w-[380px] overflow-auto rounded-so-lg border border-so-border bg-white shadow-2xl">
                <div className="flex items-center justify-between border-b border-so-border px-4 py-3">
                  <p className="font-display text-base leading-6 font-bold tracking-[-0.1px]">Notifications</p>
                  {notifications.length > 0 && (
                    <button type="button" onClick={markAllRead} className="text-[13px] font-medium text-so-primary">
                      Mark all read
                    </button>
                  )}
                </div>
                {notifications.length === 0 ? (
                  <p className="px-4 py-6 text-center text-xs text-so-text-muted">No new alerts or dispatch updates.</p>
                ) : (
                  notifications.map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => {
                        patch((s) => {
                          s.soSeen = [...new Set([...(s.soSeen ?? []), n.id])];
                        });
                        setNotifOpen(false);
                        navigate(n.to);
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
                  ))
                )}
              </div>
            </>
          )}
        </header>
        {/* CHANGED: apply hub-scroll thin scrollbar to desktop operator main container */}
        <main className="hub-scroll min-h-0 flex-1 overflow-auto px-6 py-4">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
