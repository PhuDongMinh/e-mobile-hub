import { useEffect } from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import GlobalStatusBar from '../components/student/GlobalStatusBar.jsx';
import StudentBottomNav from '../components/student/StudentBottomNav.jsx';
import SystemDialog from '../components/student/SystemDialog.jsx';
import { getSession, refreshSession } from '../services/authService.js';

export default function StudentLayout() {
  const session = getSession();

  useEffect(() => {
    if (!session?.token) return;
    refreshSession().catch(() => {});
  }, [session?.token]);

  if (!session?.token) {
    return <Navigate to="/login" replace />;
  }

  return (
    <div className="min-h-screen bg-hub-surface font-body text-hub-ink">
      <div className="mx-auto flex h-dvh max-w-[375px] flex-col">
        <div className="relative flex min-h-0 flex-1 flex-col">
          <Outlet />
          <GlobalStatusBar />
        </div>
        <StudentBottomNav />
      </div>
      <SystemDialog />
    </div>
  );
}
