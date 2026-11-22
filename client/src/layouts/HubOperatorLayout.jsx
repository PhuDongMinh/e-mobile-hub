import { useNavigate } from 'react-router-dom';
import { APP_ROUTES } from '../app/routes.js';
import RoleShell from '../components/operator/RoleShell.jsx';
import { HUB, markAllRead, useHo } from '../services/hoStore.js';

export default function HubOperatorLayout() {
  const navigate = useNavigate();
  // CHANGED: Read live activeHub from useHo() instead of static HUB constant
  const { orders, notifications, activeHub } = useHo();
  const hubCode = activeHub?.code || activeHub?.id || HUB.code;
  const hubName = activeHub?.name || HUB.name;
  const awaiting = orders.filter((o) => o.status === 'awaiting').length;

  return (
    <RoleShell
      role="Hub Operator"
      identity={{ icon: 'map-pin', code: hubCode, name: hubName, detail: HUB.detail }}
      nav={[
        {
          items: [
            { to: APP_ROUTES.HO_MY_HUB, label: 'My hub', icon: 'layout-dashboard' },
            { to: APP_ROUTES.HO_ORDERS, label: 'Orders', icon: 'arrow-left-right', count: awaiting },
          ],
        },
      ]}
      scope={{ code: hubCode, label: hubName }}
      searchPlaceholder="Search vehicle or order ID"
      user={{ name: activeHub?.operator || 'Hub Operator', detail: `Hub Operator · ${hubCode} only` }}
      notifications={{
        items: notifications,
        footer: `Only ${hubCode} events are shown here`,
        onMarkAll: () => markAllRead(notifications),
        onOpen: (n) => navigate(`${APP_ROUTES.HO_ORDERS}?id=${n.order}`),
      }}
    />
  );
}
