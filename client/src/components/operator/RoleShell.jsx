import { useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import SoIcon from './SoIcon.jsx';

/**
 * Sidebar + topbar shared by the SO, HO and MT workspaces (Figma "Sidebar SO/HO/MT" + "Topbar").
 * `nav` is a list of groups; a group without `group` renders without a caption.
 */
export default function RoleShell({ role, identity, nav, scope, searchPlaceholder, user, notifications }) {
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const items = nav.flatMap((g) => g.items);
  const title = items.find((i) => pathname.startsWith(i.to))?.label ?? role;
  const unread = notifications?.items.filter((n) => n.unread).length ?? 0;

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
          <div className="flex items-center gap-2.5 border-t border-so-inverse-border pt-3 pl-2">
            <span className="rounded-full bg-so-inverse-raised p-1.5 text-so-inverse-muted">
              <SoIcon name="user-round" />
            </span>
            <div className="whitespace-nowrap">
              <p className="text-[13px] leading-5 font-medium text-white">{user.name}</p>
              <p className="text-xs leading-4 text-so-inverse-muted">{user.detail}</p>
            </div>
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
          <span className="flex items-center gap-1.5 text-xs text-so-text-secondary">
            <span className="size-2 rounded-full bg-so-available" />
            Live · synced 4s ago
          </span>
          <label className="flex h-8 w-[280px] items-center gap-2 rounded-so-md border border-so-border bg-so-base px-2.5 text-[13px] text-so-text-muted">
            <SoIcon name="search" />
            <input placeholder={searchPlaceholder} className="min-w-0 flex-1 bg-transparent text-so-text outline-none placeholder:text-so-text-muted" />
            <span className="text-xs">/</span>
          </label>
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
