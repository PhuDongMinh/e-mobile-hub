import { useMemo } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { APP_ROUTES } from '../app/routes.js';
import RoleShell from '../components/operator/RoleShell.jsx';
// ADDED: Enforce MAINTENANCE_STAFF role guard
import { getSession, HOME_BY_ROLE } from '../services/authService.js';
// CHANGED: Read logged-in technician name dynamically and wire top-bar search across tasks
import { getCurrentTechnicianName, markAllRead, TEAM, useMt } from '../services/mtStore.js';

export default function MaintenanceLayout() {
  const navigate = useNavigate();
  const tasks = useMt((s) => s.tasks);
  const notifications = useMt((s) => s.notifications);
  const assigned = tasks.filter((t) => t.status === 'assigned').length;
  const technicianName = getCurrentTechnicianName();

  const searchItems = useMemo(
    () =>
      tasks.map((t) => ({
        id: `task:${t.id}`,
        kind: 'Task',
        title: `${t.id} · ${t.title}`,
        subtitle: `${t.hub} · ${t.equipment} · ${t.status}`,
        keywords: `${t.incident ?? ''} ${t.hubCode ?? ''}`,
        to: APP_ROUTES.TASK_DETAIL.replace(':id', t.id),
      })),
    [tasks]
  );

  const session = getSession();
  if (!session?.token) {
    return <Navigate to="/login" replace />;
  }
  if (session.user?.role && session.user.role !== 'MAINTENANCE_STAFF') {
    return <Navigate to={HOME_BY_ROLE[session.user.role] ?? '/login'} replace />;
  }

  return (
    <RoleShell
      role="Maintenance"
      identity={{ icon: 'user-cog', code: TEAM.code, name: TEAM.name, detail: TEAM.hubs }}
      nav={[{ items: [{ to: APP_ROUTES.ASSIGNED_TASKS, label: 'My tasks', icon: 'clipboard-check', count: assigned }] }]}
      scope={{ code: TEAM.code, label: 'Maintenance' }}
      searchPlaceholder="Search task or equipment ID"
      searchItems={searchItems}
      user={{ name: technicianName, detail: `Technician · ${TEAM.id}` }}
      notifications={{
        items: notifications,
        onMarkAll: () => markAllRead(notifications),
        onOpen: (n) => navigate(APP_ROUTES.TASK_DETAIL.replace(':id', n.task)),
      }}
    />
  );
}
