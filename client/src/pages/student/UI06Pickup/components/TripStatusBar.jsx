import { useEffect, useState } from 'react';

export default function TripStatusBar({ trip }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.floor((now - trip.startedAt) / 1000));
  const clock = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;

  return (
    <div className="flex shrink-0 items-center gap-2.5 bg-hub-ink px-4 py-3 text-sm leading-[1.4] font-medium text-hub-surface">
      <span className="size-2.5 shrink-0 rounded-full bg-hub-available" />
      <span className="min-w-0 flex-1 truncate">Trip in progress · {trip.vehicle.code}</span>
      <span className="tabular-nums">{clock}</span>
    </div>
  );
}
