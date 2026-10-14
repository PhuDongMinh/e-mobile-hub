import { Outlet } from 'react-router-dom';
import { useAuth } from '../features/auth/useAuth.js';

export default function MaintenanceLayout() {
  const { user, logout } = useAuth();

  return (
    <div className="min-h-screen bg-slate-950 p-6 text-white">
      <header className="mb-6 flex items-center justify-between border-b border-slate-700 pb-4">
        <div>
          <h1 className="text-2xl font-bold">Maintenance Workspace</h1>
          {user && (
            <p className="text-xs text-slate-400 mt-1">
              Signed in as: <span className="text-emerald-400 font-semibold">{user.fullName || user.email}</span> ({user.role})
            </p>
          )}
        </div>
        <button
          onClick={logout}
          className="rounded-full bg-red-500/20 px-3.5 py-1.5 text-xs font-medium text-red-300 hover:bg-red-500/30 transition-colors cursor-pointer"
        >
          Sign out
        </button>
      </header>
      <Outlet />
    </div>
  );
}
