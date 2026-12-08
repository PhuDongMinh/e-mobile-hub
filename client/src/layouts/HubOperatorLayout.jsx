import { useMemo } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { APP_ROUTES } from '../app/routes.js';
import RoleShell from '../components/operator/RoleShell.jsx';
// ADDED: Prefer signed-in Hub Operator's fullName & enforce HUB_OPERATOR role guard
import { getSession, HOME_BY_ROLE } from '../services/authService.js';
import { HUB, markAllRead, useHo } from '../services/hoStore.js';

export default function HubOperatorLayout() {
  const navigate = useNavigate();
  // CHANGED: Read live activeHub & vehicles from useHo() and build top-bar search index
  const { orders, vehicles, notifications, activeHub } = useHo();
  const hubCode = activeHub?.code || activeHub?.id || HUB.code;
  const hubName = activeHub?.name || HUB.name;
  const awaiting = orders.filter((o) => o.status === 'awaiting').length;

  const searchItems = useMemo(
    () => [
      ...orders.map((o) => ({
        id: `ord:${o.code}`,
        kind: 'Order',
        title: o.code,
        subtitle: `${o.direction === 'out' ? `To ${o.peer}` : `From ${o.peer}`} · ${o.qty} e-bikes · ${o.status}`,
        keywords: `${o.peer} ${o.peerFull ?? ''} ${o.vehicles ?? ''}`,
        to: `${APP_ROUTES.HO_ORDERS}?id=${o.code}`,
      })),
      ...vehicles.map((v) => ({
        id: `veh:${v.id}`,
        kind: 'Vehicle',
        title: v.id,
        subtitle: `${v.battery}% battery · Available at ${hubCode}`,
        keywords: `${hubCode} ${hubName}`,
        to: APP_ROUTES.HO_MY_HUB,
      })),
    ],
    [orders, vehicles, hubCode, hubName]
  );

  const session = getSession();
  if (!session?.token) {
    return <Navigate to="/login" replace />;
  }
  if (session.user?.role && session.user.role !== 'HUB_OPERATOR') {
    return <Navigate to={HOME_BY_ROLE[session.user.role] ?? '/login'} replace />;
  }

  return (
    <RoleShell
      role="Hub Operator"
      identity={{ icon: 'map-pin', code: hubCode, name: hubName, detail: HUB.detail }}
      nav={[
        {
          items: [
            { to: APP_ROUTES.HO_MY_HUB, label: 'My hub', icon: 'layout-dashboard' },
            { to: APP_ROUTES.HO_ORDERS, label: 'Orders', icon: 'arrow-left-right', count: awaiting },
            { to: APP_ROUTES.HO_CHARGING, label: 'Charging queue', icon: 'plug-zap' },
          ],
        },
      ]}
      scope={{ code: hubCode, label: hubName }}
      searchPlaceholder="Search vehicle or order ID"
      searchItems={searchItems}
      user={{ name: getSession()?.user?.fullName || activeHub?.operator || 'Hub Operator', detail: `Hub Operator · ${hubCode} only` }}
      notifications={{
        items: notifications,
        footer: `Only ${hubCode} events are shown here`,
        onMarkAll: () => markAllRead(notifications),
        onOpen: (n) => navigate(`${APP_ROUTES.HO_ORDERS}?id=${n.order}`),
      }}
    />
  );
}
