import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { APP_ROUTES } from '../app/routes.js';

// Stroke icons for the SO sidebar (24 × 24, drawn at 18 px).
const PATHS = {
  overview: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  hubs: 'M4 20V8l8-4 8 4v12M9 20v-6h6v6M4 20h16',
  incidents: 'M12 4 3 20h18L12 4zM12 10v4M12 17v.5',
  redistribution: 'M4 8h13l-3-3M20 16H7l3 3',
  charging: 'M7 7h8v10H7zM15 10h2a2 2 0 0 1 2 2v1M10 9.5 9 12h3l-1 2.5',
  simulation: 'M9 4h6M10 4v6l-5 8.5A1 1 0 0 0 5.9 20h12.2a1 1 0 0 0 .9-1.5L14 10V4M7.5 15h9',
  audit: 'M6 4h9l3 3v13H6zM9 10h6M9 14h6M9 18h3',
};

function NavIcon({ name }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={PATHS[name]} />
    </svg>
  );
}

const NAV = [
  {
    group: 'Monitor',
    items: [
      { to: APP_ROUTES.NETWORK_DASHBOARD, label: 'Network overview', icon: 'overview' },
      { to: '/system/hub/all', label: 'Hubs & resources', icon: 'hubs' },
    ],
  },
  {
    group: 'Operate',
    items: [
      { to: APP_ROUTES.INCIDENT_MANAGEMENT, label: 'Incidents', icon: 'incidents' },
      { to: APP_ROUTES.DISPATCH, label: 'Redistribution', icon: 'redistribution' },
      { to: APP_ROUTES.CHARGING_POLICY, label: 'Smart charging', icon: 'charging' },
    ],
  },
  {
    group: 'Analyse',
    items: [{ to: APP_ROUTES.WHAT_IF, label: 'Simulation', icon: 'simulation' }],
  },
];

const TITLES = [
  [APP_ROUTES.NETWORK_DASHBOARD, 'Network overview'],
  ['/system/hub', 'Hubs & resources'],
  [APP_ROUTES.INCIDENT_MANAGEMENT, 'Incidents'],
  [APP_ROUTES.DISPATCH, 'Redistribution'],
  [APP_ROUTES.CHARGING_POLICY, 'Smart charging'],
  [APP_ROUTES.WHAT_IF, 'Simulation'],
];

export default function OperatorLayout() {
  const { pathname } = useLocation();
  const title = TITLES.find(([prefix]) => pathname.startsWith(prefix))?.[1] ?? 'Operations';

  return (
    <div className="flex h-screen bg-so-canvas font-body text-hub-ink">
      <aside className="flex w-[232px] shrink-0 flex-col bg-so-sidebar px-3 py-5 text-white">
        <div className="mb-8 flex items-center gap-3 px-2">
          <span className="grid size-[30px] place-items-center rounded-lg bg-hub-primary/80 text-sm font-bold text-so-sidebar">S</span>
          <div className="leading-tight">
            <p className="text-[15px] font-semibold">SEMH</p>
            <p className="text-xs text-so-sidebar-muted">System Operator</p>
          </div>
        </div>
        <nav className="flex-1 space-y-6">
          {NAV.map(({ group, items }) => (
            <div key={group}>
              <p className="mb-2 px-3 text-[11px] font-semibold tracking-wider text-so-sidebar-muted uppercase">{group}</p>
              {items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    `relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-[13px] ${
                      isActive ? 'bg-so-sidebar-active font-medium text-white before:absolute before:top-2 before:-left-3 before:h-6 before:w-[3px] before:rounded-r before:bg-hub-primary' : 'text-white/80 hover:bg-white/5'
                    }`
                  }
                >
                  <NavIcon name={item.icon} />
                  {item.label}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-4 border-b border-hub-border bg-white px-6">
          <span className="rounded-md bg-so-sidebar px-2.5 py-1 text-[11px] font-semibold tracking-wider text-white">
            <span className="mr-1.5 inline-block size-1.5 rounded-full bg-hub-primary align-middle" />
            NETWORK
          </span>
          <h1 className="text-[15px] font-semibold">{title}</h1>
        </header>
        <main className="min-h-0 flex-1 overflow-auto p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
