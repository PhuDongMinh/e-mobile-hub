import { useCallback, useEffect, useMemo, useState } from 'react';
import { estimateBatterySocProgress } from '@e-mobile-hub/shared/charging/physics';
import {
  DEFAULT_POLICY_ID,
  getVietnamClockParts,
  isPolicyInScheduleWindow,
  sortPoliciesByPriorityRank,
} from '@e-mobile-hub/shared/charging/policy';
import { SmartChargingPolicyStatus } from '@e-mobile-hub/shared/domain/enum';
import { SOCKET_EVENTS } from '@e-mobile-hub/shared/events';
import {
  Button,
  Card,
  Confirm,
  PageHeader,
  Tag,
  Toast,
  inputClass,
} from '../../components/operator/NetworkParts.jsx';
import PolicyEditor from '../../components/operator/charging/PolicyEditor.jsx';
import PolicyTimelineCard from '../../components/operator/charging/PolicyTimelineCard.jsx';
import {
  CLEAR_PAGE_SIZE,
  PRIORITY_LABELS,
  VEHICLE_CATEGORY_SHORT,
  buildPolicyTimelineSegments,
  formatDays,
  resolveEffectivePolicyClient,
} from '../../components/operator/charging/chargingPolicyUtils.js';
import useSocketRefresh from '../../hooks/useSocketRefresh.js';
import { getSession } from '../../services/authService.js';
import {
  activateChargingPolicy,
  cancelFleetQueueItem,
  clearChargingBay,
  deactivateChargingPolicy,
  deleteChargingPolicy,
  enqueueFleetVehiclesBatch,
  fetchChargingPolicyDetailsList,
  fetchFleetChargingQueue,
  plugInFleetQueueBatch,
  plugInFleetQueueItem,
  stopFleetQueueItem,
  updateChargingPolicy,
} from '../../services/chargingService.js';
import { simNowMs, useSimClock } from '../../services/clockService.js';
import { refreshNetwork, useNetwork } from '../../services/networkService.js';
import { act } from '../../services/soStore.js';

export default function UI15ChargingPolicyPageHub() {
  const network = useNetwork();
  const sessionUser = getSession()?.user ?? null;
  const managedHubId = sessionUser?.managedHubId ?? '';

  const [policies, setPolicies] = useState([]);
  const [loadingPolicies, setLoadingPolicies] = useState(true);
  const [policyError, setPolicyError] = useState(null);
  const [editing, setEditing] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [toast, setToast] = useState(null);
  const [togglingId, setTogglingId] = useState(null);
  const [showInactive, setShowInactive] = useState(false);

  // Drag & drop priorityRank state (scoped to managedHubId)
  const [draggedPolicyId, setDraggedPolicyId] = useState(null);
  const [dragOverPolicyId, setDragOverPolicyId] = useState(null);

  const { nowMs: simClockMs } = useSimClock(1000);
  const [queueData, setQueueData] = useState(null);
  const [liveNowMs, setLiveNowMs] = useState(() => simNowMs());
  const [queueLoading, setQueueLoading] = useState(false);
  const [queueError, setQueueError] = useState(null);
  const [queueBusyId, setQueueBusyId] = useState(null);

  // Clear bay pagination
  const [clearPage, setClearPage] = useState(1);

  // Mass Enqueue state
  const [showEnqueue, setShowEnqueue] = useState(false);
  const [enqueueSearch, setEnqueueSearch] = useState('');
  const [selectedVehicleIds, setSelectedVehicleIds] = useState([]);
  const [enqueueForce, setEnqueueForce] = useState(false);
  const [enqueuing, setEnqueuing] = useState(false);

  // Mass Plug-in state
  const [selectedReadyCodes, setSelectedReadyCodes] = useState([]);
  const [batchPlugging, setBatchPlugging] = useState(false);

  const flash = useCallback((msg) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2800);
  }, []);

  const loadPolicies = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoadingPolicies(true);
    setPolicyError(null);
    try {
      const items = await fetchChargingPolicyDetailsList();
      setPolicies(sortPoliciesByPriorityRank(items));
    } catch (err) {
      if (!silent) setPolicyError(err?.message || 'Unable to load smart charging policies.');
    } finally {
      if (!silent) setLoadingPolicies(false);
    }
  }, []);

  useEffect(() => {
    loadPolicies();
  }, [loadPolicies]);

  const hubs = useMemo(() => network?.hubs ?? [], [network]);
  const hubsById = useMemo(() => new Map(hubs.map((h) => [h.id, h])), [hubs]);
  const selectedHub = hubsById.get(managedHubId) ?? null;

  const loadQueue = useCallback(async (hubId, { silent = false } = {}) => {
    if (!hubId) return;
    if (!silent) setQueueLoading(true);
    setQueueError(null);
    try {
      const data = await fetchFleetChargingQueue(hubId);
      setQueueData(data);
    } catch (err) {
      if (!silent) setQueueError(err?.message || 'Unable to load hub charging queue.');
    } finally {
      if (!silent) setQueueLoading(false);
    }
  }, []);

  useEffect(() => {
    if (managedHubId) {
      setClearPage(1);
      setSelectedReadyCodes([]);
      loadQueue(managedHubId);
    }
  }, [managedHubId, loadQueue]);

  const hasActiveCharging = useMemo(
    () => (queueData?.items ?? []).some((i) => i.status === 'CHARGING'),
    [queueData]
  );

  useEffect(() => {
    if (!hasActiveCharging) return;
    setLiveNowMs(simNowMs());
    const id = setInterval(() => setLiveNowMs(simNowMs()), 1000);
    return () => clearInterval(id);
  }, [hasActiveCharging]);

  useSocketRefresh(
    [
      SOCKET_EVENTS.CHARGING_FLEET_QUEUE_UPDATED,
      SOCKET_EVENTS.CHARGING_FLEET_COMPLETED,
      SOCKET_EVENTS.CHARGING_POLICY_UPDATED,
      SOCKET_EVENTS.CHARGING_UPDATED,
      SOCKET_EVENTS.CHARGING_STATION_STATUS_CHANGED,
    ],
    () => {
      loadPolicies({ silent: true });
      if (managedHubId) loadQueue(managedHubId, { silent: true });
    }
  );

  const eligibleHubVehicles = useMemo(() => {
    if (!network?.vehicles || !managedHubId) return [];
    const queuedVehicleIds = new Set((queueData?.items ?? []).map((i) => i.vehicleId));
    return network.vehicles
      .filter(
        (v) =>
          v.hubId === managedHubId &&
          v.status !== 'IN_USE' &&
          v.status !== 'CHARGING' &&
          v.status !== 'RESERVED' &&
          v.status !== 'MAINTENANCE' &&
          !queuedVehicleIds.has(v.id)
      )
      .sort((a, b) => (a.battery ?? 100) - (b.battery ?? 100));
  }, [network, managedHubId, queueData]);

  const filteredEnqueueVehicles = useMemo(() => {
    const q = enqueueSearch.trim().toLowerCase();
    if (!q) return eligibleHubVehicles;
    return eligibleHubVehicles.filter(
      (v) =>
        String(v.code ?? '').toLowerCase().includes(q) ||
        String(v.kind ?? '').toLowerCase().includes(q)
    );
  }, [eligibleHubVehicles, enqueueSearch]);

  useEffect(() => {
    const eligibleSet = new Set(eligibleHubVehicles.map((v) => v.id));
    setSelectedVehicleIds((prev) => prev.filter((id) => eligibleSet.has(id)));
  }, [eligibleHubVehicles]);

  const activePolicies = useMemo(
    () =>
      policies.filter(
        (p) =>
          p.isDefault ||
          p.id === DEFAULT_POLICY_ID ||
          p.isActive ||
          p.status === SmartChargingPolicyStatus.ACTIVE
      ),
    [policies]
  );

  const activeHubPolicies = useMemo(
    () =>
      activePolicies.filter(
        (p) => !p.isDefault && p.id !== DEFAULT_POLICY_ID && p.hubId === managedHubId
      ),
    [activePolicies, managedHubId]
  );

  const activeGlobalPolicies = useMemo(
    () => activePolicies.filter((p) => !p.hubId),
    [activePolicies]
  );

  const inactiveHubPolicies = useMemo(
    () =>
      policies.filter(
        (p) =>
          !p.isDefault &&
          p.id !== DEFAULT_POLICY_ID &&
          !p.isActive &&
          p.status !== SmartChargingPolicyStatus.ACTIVE &&
          p.hubId === managedHubId
      ),
    [policies, managedHubId]
  );

  const handleReorderDrop = async (targetPolicy) => {
    if (
      !draggedPolicyId ||
      draggedPolicyId === targetPolicy.id ||
      targetPolicy.hubId !== managedHubId
    ) {
      setDraggedPolicyId(null);
      setDragOverPolicyId(null);
      return;
    }
    const draggedPolicy = activeHubPolicies.find((p) => p.id === draggedPolicyId);
    const targetRank = targetPolicy.priorityRank;
    setDraggedPolicyId(null);
    setDragOverPolicyId(null);
    if (!draggedPolicy || !targetRank) return;

    const reordered = activeHubPolicies.filter((p) => p.id !== draggedPolicy.id);
    const targetIndex = activeHubPolicies.findIndex((p) => p.id === targetPolicy.id);
    if (targetIndex < 0) return;
    reordered.splice(targetIndex, 0, draggedPolicy);
    const optimisticHub = reordered.map((p, idx) => ({ ...p, priorityRank: idx + 1 }));
    setPolicies(
      sortPoliciesByPriorityRank([...optimisticHub, ...activeGlobalPolicies, ...inactiveHubPolicies])
    );

    try {
      await updateChargingPolicy(draggedPolicy.id, { priorityRank: targetRank });
      await loadPolicies({ silent: true });
      if (managedHubId) await loadQueue(managedHubId, { silent: true });
      flash(`${draggedPolicy.name} moved to rank #${targetRank}`);
    } catch (err) {
      flash(err?.message || 'Could not reorder policy priority.');
      await loadPolicies({ silent: true });
    }
  };

  const handleToggleActive = async (policy) => {
    setTogglingId(policy.id);
    try {
      if (policy.isActive) {
        await deactivateChargingPolicy(policy.id);
        act({ module: 'Smart charging', action: 'Deactivated policy', target: policy.id, detail: policy.name });
        flash(`${policy.name} deactivated`);
      } else {
        await activateChargingPolicy(policy.id);
        act({ module: 'Smart charging', action: 'Activated policy', target: policy.id, detail: policy.name });
        flash(`${policy.name} activated`);
      }
      await loadPolicies();
      if (managedHubId) await loadQueue(managedHubId);
    } catch (err) {
      flash(err?.message || 'Could not update policy status.');
    } finally {
      setTogglingId(null);
    }
  };

  const handleDeletePolicy = async () => {
    if (!deleteTarget) return;
    try {
      await deleteChargingPolicy(deleteTarget.id);
      act({ module: 'Smart charging', action: 'Deleted policy', target: deleteTarget.id, detail: deleteTarget.name });
      flash(`${deleteTarget.name} deleted`);
      setDeleteTarget(null);
      await loadPolicies();
      if (managedHubId) await loadQueue(managedHubId);
    } catch (err) {
      flash(err?.message || 'Could not delete policy.');
    }
  };

  const handlePlugIn = async (item) => {
    setQueueBusyId(item.sessionId);
    try {
      await plugInFleetQueueItem(item.sessionId);
      act({ module: 'Smart charging', action: 'Plugged in fleet vehicle', target: item.sessionId, detail: `${item.vehicleCode} at ${item.chargerCode}` });
      await Promise.all([loadQueue(managedHubId), refreshNetwork().catch(() => {})]);
      flash(`${item.vehicleCode} plugged in at ${item.chargerCode}`);
    } catch (err) {
      flash(err?.message || 'Could not plug in vehicle.');
    } finally {
      setQueueBusyId(null);
    }
  };

  const handleBatchPlugIn = async () => {
    if (!managedHubId) return;
    const readyItems = (queueData?.items ?? []).filter((i) => i.status === 'PENDING' && i.canPlugInNow);
    const targetIds =
      selectedReadyCodes.length > 0 ? selectedReadyCodes : readyItems.map((i) => i.sessionId);
    if (targetIds.length === 0) return;

    setBatchPlugging(true);
    try {
      const res = await plugInFleetQueueBatch({ hubId: managedHubId, sessionIds: targetIds });
      const okCount = res?.pluggedIn?.length ?? 0;
      const skipCount = res?.skipped?.length ?? 0;
      setSelectedReadyCodes([]);
      await Promise.all([loadQueue(managedHubId), refreshNetwork().catch(() => {})]);
      flash(
        skipCount > 0
          ? `Plugged in ${okCount} vehicle(s) · ${skipCount} skipped`
          : `Plugged in ${okCount} vehicle(s)`
      );
    } catch (err) {
      flash(err?.message || 'Batch plug-in failed.');
    } finally {
      setBatchPlugging(false);
    }
  };

  const handleStop = async (item) => {
    setQueueBusyId(item.sessionId);
    try {
      const res = await stopFleetQueueItem(item.sessionId);
      act({ module: 'Smart charging', action: 'Stopped fleet charging', target: item.sessionId, detail: `${item.vehicleCode} · final ${res?.finalBattery ?? item.currentBattery}%` });
      await Promise.all([loadQueue(managedHubId), refreshNetwork().catch(() => {})]);
      flash(`${item.vehicleCode} completed (${res?.finalBattery ?? item.currentBattery}%)`);
    } catch (err) {
      flash(err?.message || 'Could not stop charging session.');
    } finally {
      setQueueBusyId(null);
    }
  };

  const handleCancelQueue = async (item) => {
    setQueueBusyId(item.sessionId);
    try {
      await cancelFleetQueueItem(item.sessionId);
      act({ module: 'Smart charging', action: 'Removed from charging queue', target: item.sessionId, detail: item.vehicleCode });
      await Promise.all([loadQueue(managedHubId), refreshNetwork().catch(() => {})]);
      flash(`${item.vehicleCode} removed from queue`);
    } catch (err) {
      flash(err?.message || 'Could not remove queue item.');
    } finally {
      setQueueBusyId(null);
    }
  };

  const handleClearBay = async (bay) => {
    setQueueBusyId(`clear:${bay.chargerId}`);
    try {
      await clearChargingBay(bay.chargerId);
      act({ module: 'Smart charging', action: 'Cleared charging bay', target: bay.chargerCode, detail: `Moved ${bay.vehicleCode} out of ${bay.slotNumber}` });
      await Promise.all([loadQueue(managedHubId), refreshNetwork().catch(() => {})]);
      flash(`Bay ${bay.slotNumber} (${bay.chargerCode}) cleared`);
    } catch (err) {
      flash(err?.message || 'Could not clear charging bay.');
    } finally {
      setQueueBusyId(null);
    }
  };

  const handleBatchEnqueueSubmit = async (e) => {
    e.preventDefault();
    if (!managedHubId || selectedVehicleIds.length === 0) return;
    setEnqueuing(true);
    try {
      const res = await enqueueFleetVehiclesBatch({
        hubId: managedHubId,
        vehicleIds: selectedVehicleIds,
        force: enqueueForce,
      });
      const okCount = res?.enqueued?.length ?? 0;
      const skipCount = res?.skipped?.length ?? 0;
      act({
        module: 'Smart charging',
        action: 'Batch queued fleet vehicles',
        target: managedHubId,
        detail: `${okCount} queued${enqueueForce ? ' · forced' : ''}${skipCount ? ` · ${skipCount} skipped` : ''}`,
      });
      setShowEnqueue(false);
      setEnqueueSearch('');
      setSelectedVehicleIds([]);
      setEnqueueForce(false);
      await Promise.all([loadQueue(managedHubId), refreshNetwork().catch(() => {})]);
      flash(
        skipCount > 0
          ? `Queued ${okCount} vehicle(s) · ${skipCount} skipped (${res.skipped[0]?.reason ?? ''})`
          : `Queued ${okCount} vehicle(s)`
      );
    } catch (err) {
      flash(err?.message || 'Failed to queue selected vehicles.');
    } finally {
      setEnqueuing(false);
    }
  };

  if (editing) {
    return (
      <PolicyEditor
        policy={editing === 'new' ? null : policies.find((p) => p.id === editing)}
        hubs={hubs}
        lockedHubId={managedHubId}
        padded
        onClose={() => setEditing(null)}
        onSaved={async (msg) => {
          setEditing(null);
          await loadPolicies();
          if (managedHubId) await loadQueue(managedHubId);
          flash(msg);
        }}
      />
    );
  }

  const now = new Date(simClockMs);
  const vnNow = getVietnamClockParts(now);
  const hour = vnNow.minutesOfDay / 60;

  const timelineRows = buildPolicyTimelineSegments(activePolicies, now, managedHubId);
  const effectivePolicy =
    queueData?.appliedPolicy ?? resolveEffectivePolicyClient(policies, now, managedHubId);
  const queueItems = queueData?.items ?? [];
  const readyItems = queueItems.filter((i) => i.status === 'PENDING' && i.canPlugInNow);
  const recommendedItem = queueItems.find(
    (i) => i.sessionId === queueData?.recommendedNextSessionId
  );

  const baysAwaitingClear = queueData?.baysAwaitingClear ?? [];
  const totalClearPages = Math.max(1, Math.ceil(baysAwaitingClear.length / CLEAR_PAGE_SIZE));
  const safeClearPage = Math.min(clearPage, totalClearPages);
  const visibleClearBays = baysAwaitingClear.slice(
    (safeClearPage - 1) * CLEAR_PAGE_SIZE,
    safeClearPage * CLEAR_PAGE_SIZE
  );

  const allFilteredSelected =
    filteredEnqueueVehicles.length > 0 &&
    filteredEnqueueVehicles.every((v) => selectedVehicleIds.includes(v.id));

  const toggleSelectAllEnqueue = () => {
    if (allFilteredSelected) {
      const filteredSet = new Set(filteredEnqueueVehicles.map((v) => v.id));
      setSelectedVehicleIds((prev) => prev.filter((id) => !filteredSet.has(id)));
    } else {
      setSelectedVehicleIds((prev) => [
        ...new Set([...prev, ...filteredEnqueueVehicles.map((v) => v.id)]),
      ]);
    }
  };

  const renderPolicyRow = (p, { editable }) => {
    const isDefault = p.isDefault || p.id === DEFAULT_POLICY_ID;
    const scopeHub = p.hubId ? hubsById.get(p.hubId) : null;
    const canDrag = editable && !isDefault && activeHubPolicies.length > 1;
    const isDropTarget = canDrag && dragOverPolicyId === p.id && draggedPolicyId !== p.id;
    const offScheduleNow = !isDefault && !isPolicyInScheduleWindow(p, now);

    return (
      <div
        key={p.id}
        draggable={canDrag}
        onDragStart={
          canDrag
            ? (e) => {
                setDraggedPolicyId(p.id);
                e.dataTransfer.effectAllowed = 'move';
              }
            : undefined
        }
        onDragOver={
          canDrag
            ? (e) => {
                e.preventDefault();
                if (dragOverPolicyId !== p.id) setDragOverPolicyId(p.id);
              }
            : undefined
        }
        onDragLeave={
          canDrag
            ? () => {
                if (dragOverPolicyId === p.id) setDragOverPolicyId(null);
              }
            : undefined
        }
        onDrop={
          canDrag
            ? (e) => {
                e.preventDefault();
                handleReorderDrop(p);
              }
            : undefined
        }
        onDragEnd={() => {
          setDraggedPolicyId(null);
          setDragOverPolicyId(null);
        }}
        className={`flex items-start gap-3 border-t border-so-border px-4 py-3 transition-colors ${
          canDrag ? 'cursor-grab active:cursor-grabbing' : ''
        } ${draggedPolicyId === p.id ? 'opacity-50' : ''} ${
          isDropTarget ? 'bg-so-primary/5 ring-2 ring-inset ring-so-primary/40' : ''
        }`}
      >
        <span
          className={`mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-so-sm text-xs font-semibold tabular-nums ${
            isDefault ? 'bg-so-subtle text-so-text-muted' : 'bg-so-primary/10 text-so-primary'
          }`}
          title={canDrag ? 'Drag to change priority rank' : undefined}
        >
          {isDefault ? '—' : `#${p.priorityRank ?? '—'}`}
        </span>

        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            {canDrag && (
              <span className="select-none text-xs text-so-text-muted" aria-hidden="true">
                ⋮⋮
              </span>
            )}
            <span className="text-[13px] leading-5 font-medium">{p.name}</span>
            <span className="text-xs text-so-text-muted">{p.id}</span>
            {isDefault ? (
              <Tag tone="neutral" hollow>
                Fallback default
              </Tag>
            ) : offScheduleNow ? (
              <Tag tone="neutral" hollow>
                Scheduled
              </Tag>
            ) : (
              <Tag tone="available">Active</Tag>
            )}
          </div>
          <p className="text-xs text-so-text-secondary">
            {p.startTime}–{p.endTime} · {formatDays(p.days)} ·{' '}
            {scopeHub ? scopeHub.name : 'All hubs'}
          </p>
          <div className="flex flex-wrap gap-1.5">
            <span className="rounded-so-sm bg-so-subtle px-2 py-0.5 text-xs">
              {PRIORITY_LABELS[p.priority] ?? p.priority}
            </span>
            <span className="rounded-so-sm bg-so-subtle px-2 py-0.5 text-xs">
              Battery &lt; {p.minimumVehicleBatteryPercent}%
            </span>
          </div>
        </div>

        {editable && !isDefault && (
          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              variant="ghost"
              disabled={togglingId === p.id}
              onClick={() => handleToggleActive(p)}
            >
              Deactivate
            </Button>
            <Button onClick={() => setEditing(p.id)}>Edit</Button>
            <Button variant="ghost" onClick={() => setDeleteTarget(p)}>
              Delete
            </Button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex min-h-full flex-col gap-3 px-6 py-4">
      <PageHeader
        title="Hub fleet charging"
        meta={selectedHub ? `${selectedHub.code ?? selectedHub.id} · ${selectedHub.name}` : ''}
        actions={
          <Button variant="primary" disabled={!managedHubId} onClick={() => setEditing('new')}>
            New policy
          </Button>
        }
      />

      {policyError && <Toast>{policyError}</Toast>}

      <div className="flex flex-col items-start gap-3 xl:flex-row">
        <div className="flex w-full min-w-0 flex-1 flex-col gap-3">
          <Card className="overflow-hidden">
            <div className="flex items-center px-4 py-3">
              <div className="flex-1">
                <h3 className="font-display text-base leading-6 font-bold tracking-[-0.1px]">
                  Active policies
                </h3>
                {activeHubPolicies.length > 1 && (
                  <p className="text-[11px] text-so-text-muted">
                    Drag hub policy rows to reorder precedence (#1 overrides lower ranks)
                  </p>
                )}
              </div>
              <span className="text-xs text-so-text-muted">
                {loadingPolicies
                  ? 'Loading…'
                  : `${activePolicies.length} active · ${inactiveHubPolicies.length} inactive`}
              </span>
            </div>

            {!loadingPolicies && activePolicies.length === 0 && (
              <p className="border-t border-so-border px-4 py-3 text-[13px] text-so-text-muted">
                No active smart charging policies configured.
              </p>
            )}

            {activeHubPolicies.length > 0 && (
              <div>
                <div className="border-t border-so-border bg-so-subtle/40 px-4 py-1.5 text-[11px] font-semibold tracking-[0.5px] text-so-text-secondary uppercase">
                  {selectedHub ? `${selectedHub.code ?? selectedHub.id} · ${selectedHub.name}` : 'Hub policies'}
                </div>
                {activeHubPolicies.map((p) => renderPolicyRow(p, { editable: true }))}
              </div>
            )}

            {activeGlobalPolicies.length > 0 && (
              <div>
                <div className="border-t border-so-border bg-so-subtle/40 px-4 py-1.5 text-[11px] font-semibold tracking-[0.5px] text-so-text-secondary uppercase">
                  Global policies
                </div>
                {activeGlobalPolicies.map((p) => renderPolicyRow(p, { editable: false }))}
              </div>
            )}

            {inactiveHubPolicies.length > 0 && (
              <div className="border-t border-so-border bg-so-subtle/40">
                <button
                  type="button"
                  onClick={() => setShowInactive((v) => !v)}
                  className="flex w-full items-center justify-between px-4 py-2 text-xs font-medium text-so-text-secondary hover:bg-so-subtle"
                >
                  <span>Inactive policies ({inactiveHubPolicies.length})</span>
                  <span>{showInactive ? 'Hide' : 'Show'}</span>
                </button>
                {showInactive &&
                  inactiveHubPolicies.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center gap-3 border-t border-so-border/70 px-4 py-2.5 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-so-text">{p.name}</span>
                          <span className="text-so-text-muted">{p.id}</span>
                        </div>
                        <p className="text-so-text-secondary">
                          {p.startTime}–{p.endTime} · {formatDays(p.days)} ·{' '}
                          {selectedHub ? selectedHub.name : managedHubId} ·{' '}
                          {PRIORITY_LABELS[p.priority] ?? p.priority} (&lt;
                          {p.minimumVehicleBatteryPercent}%)
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <Button
                          variant="ghost"
                          disabled={togglingId === p.id}
                          onClick={() => handleToggleActive(p)}
                        >
                          Activate
                        </Button>
                        <Button onClick={() => setEditing(p.id)}>Edit</Button>
                        <Button variant="ghost" onClick={() => setDeleteTarget(p)}>
                          Delete
                        </Button>
                      </div>
                    </div>
                  ))}
              </div>
            )}
          </Card>

          <PolicyTimelineCard
            vnNow={vnNow}
            hour={hour}
            selectedHub={selectedHub}
            timelineRows={timelineRows}
          />
        </div>

        <Card className="w-full min-w-0 overflow-hidden xl:w-[440px] xl:shrink-0">
          <div className="flex flex-col gap-2 px-4 py-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="truncate font-display text-base leading-6 font-bold tracking-[-0.1px]">
                Queue now {selectedHub ? `· ${selectedHub.name}` : ''}
              </h3>
              <div className="flex items-center gap-1.5">
                <Button
                  variant="ghost"
                  disabled={!managedHubId}
                  onClick={() => setShowEnqueue((v) => !v)}
                >
                  {showEnqueue ? 'Close' : '+ Queue vehicle'}
                </Button>
                <Button
                  variant="ghost"
                  disabled={queueLoading || !managedHubId}
                  onClick={() => loadQueue(managedHubId)}
                >
                  {queueLoading ? 'Refreshing…' : 'Refresh'}
                </Button>
              </div>
            </div>
            <p className="text-xs text-so-text-secondary">
              {queueItems.length} queued · {queueData?.activeChargingCount ?? 0} charging ·{' '}
              {queueData?.availableFleetChargersCount ?? 0}/{queueData?.usableFleetChargersCount ?? 0} chargers free ·{' '}
              {`${effectivePolicy.name} (${PRIORITY_LABELS[effectivePolicy.priority] ?? effectivePolicy.priority})`}
            </p>
            {queueData?.maxHubPowerKw != null && (
              <div className="flex flex-col gap-1 pt-0.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-so-text-secondary tabular-nums">
                    Grid Load: {Number(queueData.totalAllocatedPowerKw ?? 0).toFixed(1)} /{' '}
                    {Number(queueData.maxHubPowerKw).toFixed(1)} kW
                  </span>
                  {queueData.isPowerSharingActive && <Tag tone="warning">Power sharing</Tag>}
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-so-subtle">
                  <div
                    className={`h-full rounded-full transition-all ${
                      queueData.isPowerSharingActive ? 'bg-amber-500' : 'bg-so-primary'
                    }`}
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round(
                          ((queueData.totalAllocatedPowerKw ?? 0) /
                            Math.max(1, queueData.maxHubPowerKw)) *
                            100
                        )
                      )}%`,
                    }}
                  />
                </div>
              </div>
            )}
          </div>

          {showEnqueue && (
            <form
              onSubmit={handleBatchEnqueueSubmit}
              className="flex flex-col gap-2 border-t border-so-border bg-so-subtle/50 px-4 py-3 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="font-medium text-so-text">Queue hub vehicles</p>
                {filteredEnqueueVehicles.length > 0 && (
                  <button
                    type="button"
                    onClick={toggleSelectAllEnqueue}
                    className="font-medium text-so-primary hover:underline"
                  >
                    {allFilteredSelected ? 'Clear selection' : 'Select all'}
                  </button>
                )}
              </div>
              {eligibleHubVehicles.length === 0 ? (
                <p className="text-so-text-muted">No idle vehicles available at this hub to queue.</p>
              ) : (
                <>
                  <input
                    value={enqueueSearch}
                    onChange={(e) => setEnqueueSearch(e.target.value)}
                    placeholder="Filter by vehicle code…"
                    className={`${inputClass()} h-8 text-xs`}
                  />
                  <div className="hub-scroll flex max-h-44 flex-col divide-y divide-so-border overflow-y-auto rounded-so-md border border-so-border bg-white">
                    {filteredEnqueueVehicles.map((v) => {
                      const checked = selectedVehicleIds.includes(v.id);
                      return (
                        <label
                          key={v.id}
                          className="flex cursor-pointer items-center justify-between gap-2 px-2.5 py-1.5 hover:bg-so-subtle/60"
                        >
                          <span className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setSelectedVehicleIds((prev) =>
                                  checked ? prev.filter((id) => id !== v.id) : [...prev, v.id]
                                )
                              }
                            />
                            <span className="font-medium">{v.code}</span>
                            <span className="text-so-text-muted">{v.kind}</span>
                          </span>
                          <span className="tabular-nums text-so-text-secondary">
                            {v.battery ?? 0}%
                          </span>
                        </label>
                      );
                    })}
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <label className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={enqueueForce}
                        onChange={(e) => setEnqueueForce(e.target.checked)}
                      />
                      <span>Force top priority</span>
                    </label>
                    <Button
                      variant="primary"
                      type="submit"
                      disabled={enqueuing || selectedVehicleIds.length === 0}
                    >
                      {enqueuing ? 'Adding…' : `Add selected (${selectedVehicleIds.length})`}
                    </Button>
                  </div>
                </>
              )}
            </form>
          )}

          {baysAwaitingClear.length > 0 && (
            <div className="border-t border-so-border bg-amber-500/10 px-4 py-2.5">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-amber-800">
                  Bays awaiting clear ({baysAwaitingClear.length})
                </p>
                {totalClearPages > 1 && (
                  <div className="flex items-center gap-1 text-xs">
                    <button
                      type="button"
                      disabled={safeClearPage <= 1}
                      onClick={() => setClearPage((p) => Math.max(1, p - 1))}
                      aria-label="Previous clear bay page"
                      className="grid size-6 place-items-center rounded-so-sm border border-so-border-strong bg-white text-xs font-medium disabled:opacity-40"
                    >
                      &lt;
                    </button>
                    <span className="px-1 text-[11px] text-so-text-secondary tabular-nums">
                      {safeClearPage}/{totalClearPages}
                    </span>
                    <button
                      type="button"
                      disabled={safeClearPage >= totalClearPages}
                      onClick={() => setClearPage((p) => Math.min(totalClearPages, p + 1))}
                      aria-label="Next clear bay page"
                      className="grid size-6 place-items-center rounded-so-sm border border-so-border-strong bg-white text-xs font-medium disabled:opacity-40"
                    >
                      &gt;
                    </button>
                  </div>
                )}
              </div>
              <div className="flex flex-col gap-1.5">
                {visibleClearBays.map((bay) => (
                  <div key={bay.chargerId} className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate text-so-text-secondary">
                      {bay.slotNumber} ({bay.chargerCode}) · {bay.vehicleCode}
                    </span>
                    <Button
                      variant="ghost"
                      disabled={queueBusyId === `clear:${bay.chargerId}`}
                      onClick={() => handleClearBay(bay)}
                    >
                      Clear bay
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {recommendedItem && (
            <div className="flex items-center justify-between gap-2 border-t border-so-border bg-so-available-bg/40 px-4 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-so-available">
                  Next · #{recommendedItem.rank} {recommendedItem.vehicleCode}
                </p>
                <p className="truncate text-[11px] text-so-text-secondary">
                  {recommendedItem.chargerCode} ({recommendedItem.slotNumber ?? 'Bay'})
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {readyItems.length > 1 && (
                  <Button disabled={batchPlugging} onClick={handleBatchPlugIn}>
                    {batchPlugging
                      ? 'Plugging…'
                      : selectedReadyCodes.length > 0
                        ? `Plug selected (${selectedReadyCodes.length})`
                        : `Plug all (${readyItems.length})`}
                  </Button>
                )}
                <Button
                  variant="primary"
                  disabled={queueBusyId === recommendedItem.sessionId}
                  onClick={() => handlePlugIn(recommendedItem)}
                >
                  Plug in
                </Button>
              </div>
            </div>
          )}

          {queueData &&
            !queueData.canStartMoreSessions &&
            queueItems.some((i) => i.status === 'PENDING') && (
              <div className="border-t border-so-border bg-so-warning-bg px-4 py-2 text-xs text-so-warning">
                Compatible fleet charging bays are occupied. Vehicles wait in rank order.
              </div>
            )}

          {queueError && (
            <p className="border-t border-so-border px-4 py-3 text-xs text-so-danger">{queueError}</p>
          )}

          {!queueError && queueItems.length === 0 && (
            <p className="border-t border-so-border px-4 py-3 text-[13px] text-so-text-muted">
              {queueLoading ? 'Loading fleet charging requests…' : 'No hub vehicles queued for charging here.'}
            </p>
          )}

          {queueItems.map((item, i) => {
            const minPct = effectivePolicy?.minimumVehicleBatteryPercent ?? 30;
            const isCharging = item.status === 'CHARGING';
            const busy = queueBusyId === item.sessionId;
            const catLabel = VEHICLE_CATEGORY_SHORT[item.vehicleCategory] ?? null;
            const readyChecked = selectedReadyCodes.includes(item.sessionId);
            const checkpointMs = item.batteryCheckpointAt ? Date.parse(item.batteryCheckpointAt) : NaN;
            const displayBattery =
              isCharging && Number.isFinite(checkpointMs)
                ? estimateBatterySocProgress({
                    elapsedMs: Math.max(0, liveNowMs - checkpointMs),
                    allocatedPowerKw: item.allocatedPowerKw ?? 0,
                    startingTotalEnergyKwh: item.totalEnergyKwh ?? 0,
                    batteryStartSoc: item.batteryStart ?? item.currentBattery,
                    targetBatterySoc: item.targetBattery ?? 90,
                    batteryCapacityKwh: item.batteryCapacityKwh ?? 3.9,
                    speedMultiplier: item.simulationSpeedMultiplier ?? 6,
                  }).nextSocPercent
                : item.currentBattery;

            return (
              <div
                key={item.reservationId ?? item.sessionId}
                className="flex items-center gap-2.5 border-t border-so-border px-4 py-2.5"
              >
                {item.canPlugInNow && readyItems.length > 1 && (
                  <input
                    type="checkbox"
                    checked={readyChecked}
                    aria-label={`Select ${item.vehicleCode} for plug-in`}
                    onChange={() =>
                      setSelectedReadyCodes((prev) =>
                        readyChecked
                          ? prev.filter((c) => c !== item.sessionId)
                          : [...prev, item.sessionId]
                      )
                    }
                  />
                )}
                <span
                  className={`grid size-[22px] shrink-0 place-items-center rounded-full text-xs font-medium ${
                    isCharging
                      ? 'bg-so-primary text-white'
                      : item.canPlugInNow
                        ? 'bg-so-available text-white'
                        : 'bg-so-subtle'
                  }`}
                >
                  {isCharging ? '⚡' : item.rank ?? i + 1}
                </span>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate text-[13px] leading-5 font-medium">
                      {item.vehicleCode}
                    </span>
                    {catLabel && (
                      <span className="text-[11px] text-so-text-muted">{catLabel}</span>
                    )}
                    {item.isForced && <Tag tone="warning">Forced</Tag>}
                    {isCharging && item.allocatedPowerKw != null && (
                      <span className="shrink-0 rounded-so-sm bg-so-subtle px-1.5 py-0.5 text-[11px] font-medium tabular-nums">
                        {item.isPriorityHold
                          ? 'Hold 0 kW'
                          : `⚡ ${Number(item.allocatedPowerKw).toFixed(1)} kW`}
                      </span>
                    )}
                  </div>
                  <p className="truncate text-xs text-so-text-secondary">
                    {item.chargerCode} ({item.slotNumber ?? '—'}) · {item.priorityReason}
                  </p>
                </div>

                <div className="flex shrink-0 flex-col items-end gap-1">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`font-display text-[13px] font-semibold tabular-nums ${
                        displayBattery < minPct ? 'text-so-danger' : ''
                      }`}
                    >
                      {displayBattery}%
                    </span>
                    <Tag
                      tone={isCharging ? 'available' : item.canPlugInNow ? 'info' : 'neutral'}
                      hollow={!isCharging && !item.canPlugInNow}
                    >
                      {isCharging ? 'Charging' : item.canPlugInNow ? 'Ready' : 'Queued'}
                    </Tag>
                  </div>
                  <div className="flex items-center gap-1">
                    {isCharging ? (
                      <Button variant="danger" disabled={busy} onClick={() => handleStop(item)}>
                        Stop
                      </Button>
                    ) : (
                      <>
                        {item.canPlugInNow && (
                          <Button variant="primary" disabled={busy} onClick={() => handlePlugIn(item)}>
                            Plug in
                          </Button>
                        )}
                        <Button variant="ghost" disabled={busy} onClick={() => handleCancelQueue(item)}>
                          Remove
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
          <p className="border-t border-so-border px-4 py-3 text-xs text-so-text-muted">
            Auto-charge floor: &lt;{effectivePolicy?.minimumVehicleBatteryPercent ?? 30}% SoC
          </p>
        </Card>
      </div>

      {deleteTarget && (
        <Confirm
          title={`Delete ${deleteTarget.name}?`}
          confirmLabel="Delete policy"
          danger
          onCancel={() => setDeleteTarget(null)}
          onConfirm={handleDeletePolicy}
        >
          This permanently removes {deleteTarget.name} ({deleteTarget.id}) from PostgreSQL. Remaining active policies will shift rank automatically.
        </Confirm>
      )}

      {toast && <Toast>{toast}</Toast>}
    </div>
  );
}
