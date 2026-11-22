import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { APP_ROUTES } from '../../app/routes.js';
import { EmptyState, PageBody } from '../../components/student/Blocks.jsx';
import StudentTopBar from '../../components/student/StudentTopBar.jsx';
import { listSessionsPaginated } from '../../services/chargingService.js';
import { listReports } from '../../services/incidentService.js';
import { listBookingsPaginated } from '../../services/parkingService.js';
import { listVehicleReservationsPaginated } from '../../services/reservationService.js';
import { listNotifications, markNotificationsRead, pushNotification, useNow, useStoreVersion } from '../../services/studentStore.js';
import { listTrips } from '../../services/tripService.js';
import { fmtAgo } from '../../utils/time.js';

// 31 — Notifications (List / Empty). Hydrates live PostgreSQL student activity (reservations,
// trips, parking, charging, incident reports) and marks items read when opened.
export default function StudentNotificationsPage() {
  const navigate = useNavigate();
  useStoreVersion();
  const now = useNow(30 * 1000);
  const [freshIds] = useState(() => new Set(listNotifications().filter((n) => !n.read).map((n) => n.id)));
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let active = true;
    markNotificationsRead();

    // ADDED: Hydrate real PostgreSQL student activities into Notifications so the feed is never stuck empty
    setLoading(true);
    Promise.allSettled([
      listVehicleReservationsPaginated({ limit: 8 }),
      listTrips(),
      listBookingsPaginated({ limit: 8 }),
      listSessionsPaginated({ limit: 8 }),
      listReports(),
    ]).then(([resHold, resTrips, resPark, resCharge, resReports]) => {
      if (!active) return;
      if (resHold.status === 'fulfilled') {
        for (const r of resHold.value?.items ?? []) {
          const code = r.vehicle?.code ?? r.vehicleCode ?? 'Vehicle';
          pushNotification({
            title: r.status === 'CONFIRMED' ? `Vehicle ${code} reserved` : `Reservation ${String(r.status || '').toLowerCase()}`,
            body: `${r.pickupHub?.name ?? r.pickupHubName ?? 'Hub'} · ${r.status}`,
            to: r.status === 'CONFIRMED' ? APP_ROUTES.RESERVATION_ACTIVE : APP_ROUTES.MY_RESERVATIONS,
            dedupeKey: `hold:${r.id}:${r.status}`,
            createdAt: r.updatedAt ?? r.createdAt ?? Date.now(),
            read: true,
          });
        }
      }
      if (resTrips.status === 'fulfilled') {
        for (const t of (resTrips.value ?? []).slice(0, 8)) {
          const code = t.vehicle?.code ?? t.vehicleCode ?? 'E-vehicle';
          const isOngoing = t.status === 'IN_PROGRESS';
          const startName = t.startHubName ?? t.startHub?.name ?? t.pickupHubName ?? 'Start hub';
          const endName = t.endHubName ?? t.endHub?.name ?? t.returnHubName ?? (isOngoing ? 'In progress' : 'Destination hub');
          pushNotification({
            title: isOngoing ? `Trip in progress · ${code}` : `Trip completed · ${code}`,
            body: isOngoing ? `${startName} → In progress` : `${startName} → ${endName}`,
            to: isOngoing ? APP_ROUTES.ACTIVE_TRIP : `${APP_ROUTES.ACTIVE_TRIP}/${t.id}/summary`,
            dedupeKey: `trip:${t.id}:${t.status}`,
            createdAt: t.endTime ?? t.startTime ?? t.createdAt ?? Date.now(),
            read: true,
          });
        }
      }
      if (resPark.status === 'fulfilled') {
        for (const b of resPark.value?.items ?? []) {
          pushNotification({
            title: `Parking ${b.slotNumber ?? b.code} · ${b.displayStatus ?? b.status}`,
            body: `${b.hubName ?? 'Hub'} · Booking ${b.code}`,
            to: `${APP_ROUTES.PARKING}/${encodeURIComponent(b.code)}`,
            dedupeKey: `park:${b.code}:${b.displayStatus ?? b.status}`,
            createdAt: b.updatedAt ?? b.createdAt ?? Date.now(),
            read: true,
          });
        }
      }
      if (resCharge.status === 'fulfilled') {
        for (const c of resCharge.value?.items ?? []) {
          pushNotification({
            title: `Charging ${c.chargerCode ?? c.id} · ${c.status}`,
            body: `${c.hubName ?? 'Hub'} · ${c.powerKw ? `${c.powerKw} kW` : 'Charging session'}`,
            to: `${APP_ROUTES.CHARGING}/${encodeURIComponent(c.id)}`,
            dedupeKey: `charge:${c.id}:${c.status}`,
            createdAt: c.endedAt ?? c.startedAt ?? c.createdAt ?? Date.now(),
            read: true,
          });
        }
      }
      if (resReports.status === 'fulfilled') {
        for (const r of (resReports.value ?? []).slice(0, 8)) {
          const code = r.code ?? r.id;
          pushNotification({
            title: `Incident report ${code} · ${r.status}`,
            body: r.title || r.description || 'Incident update',
            to: APP_ROUTES.MY_REPORTS,
            dedupeKey: r.status === 'REPORTED' || r.status === 'OPEN' ? `incident:${code}` : `inc:${code}:${r.status}`,
            createdAt: r.updatedAt ?? r.createdAt ?? Date.now(),
            read: true,
          });
        }
      }
      setLoading(false);
    });

    return () => {
      active = false;
    };
  }, []);

  const items = listNotifications();

  return (
    <>
      <StudentTopBar title="Notifications" />
      <PageBody>
        {items.length === 0 && !loading ? (
          <EmptyState icon="activity" title="No notifications yet" hint="Updates about reservations, trips and charging will appear here." />
        ) : items.length === 0 && loading ? (
          <p className="py-10 text-center text-sm text-hub-ink-muted">Loading updates…</p>
        ) : (
          <>
            <h2 className="font-display text-lg leading-[1.25] font-semibold text-hub-ink">Latest updates</h2>
            <ul className="flex flex-col gap-3">
              {items.map((n) => (
                <li key={n.id}>
                  <button
                    type="button"
                    disabled={!n.to}
                    onClick={() => navigate(n.to)}
                    className="flex w-full items-start gap-3 rounded-[20px] border border-hub-border bg-hub-surface p-4 text-left enabled:cursor-pointer enabled:active:bg-hub-divider"
                  >
                    <span
                      className={`mt-1.5 size-2 shrink-0 rounded-full ${freshIds.has(n.id) ? 'bg-hub-available' : 'bg-hub-border'}`}
                      aria-label={freshIds.has(n.id) ? 'New' : undefined}
                    />
                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="text-sm leading-[1.4] font-medium text-hub-ink">{n.title}</span>
                      <span className="text-xs leading-[1.45] text-hub-ink-muted">{n.body}</span>
                    </span>
                    <span className="shrink-0 text-xs text-hub-ink-subtle">{fmtAgo(n.createdAt, now)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </PageBody>
    </>
  );
}
