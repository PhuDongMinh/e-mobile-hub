import { useNavigate } from 'react-router-dom';
import { APP_ROUTES } from '../app/routes.js';
import RoleShell from '../components/operator/RoleShell.jsx';
import { HUB, markAllRead, useHo } from '../services/hoStore.js';

export default function HubOperatorLayout() {
  const navigate = useNavigate();
  const orders = useHo((s) => s.orders);
  const notifications = useHo((s) => s.notifications);
  const awaiting = orders.filter((o) => o.status === 'awaiting').length;

  return (
    <RoleShell
      role="Hub Operator"
      identity={{ icon: 'map-pin', code: HUB.id, name: HUB.name, detail: HUB.detail }}
      nav={[
        {
          items: [
            { to: APP_ROUTES.HO_MY_HUB, label: 'My hub', icon: 'layout-dashboard' },
            { to: APP_ROUTES.HO_ORDERS, label: 'Orders', icon: 'arrow-left-right', count: awaiting },
          ],
        },
      ]}
      scope={{ code: HUB.id, label: HUB.name }}
      searchPlaceholder="Search vehicle or order ID"
      user={{ name: 'Lê Văn Tài', detail: `Hub Operator · ${HUB.id} only` }}
      notifications={{
        items: notifications,
        footer: `Only ${HUB.id} events are shown here`,
        onMarkAll: () => markAllRead(notifications),
        onOpen: (n) => navigate(`${APP_ROUTES.HO_ORDERS}?id=${n.order}`),
      }}
    />
  );
}
