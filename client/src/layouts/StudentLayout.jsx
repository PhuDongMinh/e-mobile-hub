import { Outlet } from 'react-router-dom';
import StudentBottomNav from '../components/student/StudentBottomNav.jsx';

export default function StudentLayout() {
  return (
    <div className="min-h-screen bg-hub-surface font-body text-hub-ink">
      <div className="mx-auto flex h-dvh max-w-[375px] flex-col">
        <div className="flex min-h-0 flex-1 flex-col">
          <Outlet />
        </div>
        <StudentBottomNav />
      </div>
    </div>
  );
}
