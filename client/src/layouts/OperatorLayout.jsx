import { Outlet } from 'react-router-dom';

export default function OperatorLayout() {
  return (
    <div className="min-h-screen bg-slate-950 p-6">
      <header className="mb-6 border-b border-slate-700 pb-4">
        <h1 className="text-2xl font-bold">Operations Dashboard</h1>
      </header>
      <Outlet />
    </div>
  );
}
