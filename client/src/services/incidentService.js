// UI-10 incident reports (26 Incident Report, 27 My Incident Reports) wired to PostgreSQL /api/v1/incidents.
import { API_V1_ROUTES } from '@e-mobile-hub/shared/routes';
import apiClient from './apiClient.js';
import { pushNotification } from './studentStore.js';

const DRAFT_KEY = 'emh.incidentDraft';
export const MAX_PHOTOS = 3;

export const TARGET_TYPES = {
  VEHICLE: 'Vehicle',
  CHARGING_POINT: 'Charger',
  PARKING_SPACE: 'Parking bay',
};

export const ISSUE_TYPES = {
  VEHICLE: ['Mechanical damage', 'Flat tyre', 'Brakes not working', 'Lock not working', 'Battery or display fault', 'Other'],
  CHARGING_POINT: ['Port not responding', 'Cable or connector damaged', 'Display error', 'Charging stops early', 'Other'],
  PARKING_SPACE: ['Bay blocked', 'Bay sensor not detecting', 'Gate not opening', 'Damaged surface or markings', 'Other'],
};

// Status → label/colour used in 27 ("Review", "Received", "Fixed", "Closed", "Rejected").
export const REPORT_STATUS = {
  REPORTED: { label: 'Received', className: 'text-hub-charging' },
  ASSIGNED: { label: 'Review', className: 'text-hub-queued' },
  IN_PROGRESS: { label: 'Review', className: 'text-hub-queued' },
  RESOLVED: { label: 'Fixed', className: 'text-hub-available' },
  CLOSED: { label: 'Closed', className: 'text-hub-ink-subtle' },
  REJECTED: { label: 'Rejected', className: 'text-hub-unavailable' },
};

// Photo files cannot be saved in storage; they stay in memory while the app is open.
let draftPhotos = [];
export const getDraftPhotos = () => draftPhotos;
export const setDraftPhotos = (files) => {
  draftPhotos = files;
};

export function getDraft() {
  try {
    return JSON.parse(sessionStorage.getItem(DRAFT_KEY));
  } catch {
    return null;
  }
}

export function saveDraft(fields) {
  try {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify(fields));
  } catch {
    // ignore
  }
}

export function clearDraft() {
  draftPhotos = [];
  try {
    sessionStorage.removeItem(DRAFT_KEY);
  } catch {
    // ignore
  }
}

function formatEquipmentName(item) {
  const code = item.equipmentCode || item.targetId || '';
  switch (item.targetType) {
    case 'VEHICLE':
      return `Vehicle ${code}`.trim();
    case 'CHARGING_POINT':
      return `Charger ${code}`.trim();
    case 'PARKING_SPACE':
      return `Parking bay ${code}`.trim();
    default:
      return code || 'Equipment';
  }
}

export async function listReports() {
  const res = await apiClient(API_V1_ROUTES.INCIDENTS_API.MINE);
  const rows = Array.isArray(res.data) ? res.data : [];
  return rows
    .map((r) => ({
      ...r,
      id: r.code ?? r.id,
      recordId: r.id,
      equipmentName: formatEquipmentName(r),
      hubName: r.hubName || r.hubId,
      issueType: r.issueType || r.title,
      createdAt: Date.parse(r.reportedAt ?? r.createdAt) || Date.now(),
    }))
    .sort((a, b) => b.createdAt - a.createdAt);
}

export function validateReport(fields) {
  const errors = {};
  if (!fields.equipmentId) errors.equipment = 'Equipment is required.';
  if (!fields.hubId) errors.hub = 'Location is required.';
  if (!fields.issueType) errors.issueType = 'Issue type is required.';
  if (!fields.description?.trim()) errors.description = 'Description is required.';
  else if (fields.description.trim().length < 10) errors.description = 'Add a few more details (at least 10 characters).';
  return errors;
}

// POST /api/v1/incidents — draft is preserved automatically on failure.
export async function submitReport(fields, photos = []) {
  saveDraft(fields);
  setDraftPhotos(photos);

  const res = await apiClient(API_V1_ROUTES.INCIDENTS_API.BASE, {
    method: 'POST',
    body: JSON.stringify({
      targetType: fields.targetType,
      targetId: fields.equipmentId,
      issueType: fields.issueType,
      description: fields.description.trim(),
      severity: fields.severity || 'MEDIUM',
    }),
  });

  const saved = res.data ?? {};
  const reportCode = saved.code ?? saved.id;
  clearDraft();
  pushNotification({
    title: 'Incident reported',
    body: `Report ${reportCode} was sent to the operations team.`,
    to: '/student/incidents/reports',
  });
  return {
    ...saved,
    id: reportCode,
  };
}
