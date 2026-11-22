import { NavLink, Outlet, useLocation } from 'react-router-dom';
// ADDED: Show real-time Socket.IO connection state in the operator top bar
import { useSocketConnected } from '../app/providers/SocketProvider.jsx';
import { APP_ROUTES } from '../app/routes.js';
import SoIcon from '../components/operator/SoIcon.jsx';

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
  const socketConnected = useSocketConnected();
  const title = TITLES.find(([prefix]) => pathname.startsWith(prefix))?.[1] ?? 'Operations';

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
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-4 border-b border-so-border bg-white px-6">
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
          {/* CHANGED: responsive search width so header stays single-line */}
          <label className="hidden h-8 w-[200px] items-center gap-2 rounded-so-md border border-so-border bg-so-base px-2.5 text-[13px] text-so-text-muted md:flex xl:w-[280px]">
            <SoIcon name="search" />
            <input placeholder="Search hub, vehicle, order ID" className="min-w-0 flex-1 bg-transparent text-so-text outline-none placeholder:text-so-text-muted" />
            <span className="text-xs">/</span>
          </label>
          <button type="button" aria-label="Notifications" className="rounded-so-md p-1.5 text-so-text-secondary hover:bg-so-base">
            <SoIcon name="bell" size={18} />
          </button>
        </header>
        {/* CHANGED: apply hub-scroll thin scrollbar to desktop operator main container */}
        <main className="hub-scroll min-h-0 flex-1 overflow-auto px-6 py-4">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
