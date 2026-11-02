// UI-10 incident reports (26 Incident Report, 27 My Incident Reports).
// Planned endpoints (docs/ui06-ui10.md §UI10): POST /incidents/reports (multipart), GET /incidents/my-reports.
// Until they exist, reports are stored on this device. The draft survives a failed submission (26 Draft Preserved).
import { load, pushNotification, save, simulateRequest } from './studentStore.js';

const REPORTS = 'incidentReports';
const DRAFT_KEY = 'emh.incidentDraft';
export const MAX_PHOTOS = 3;

export const TARGET_TYPES = {
  VEHICLE: 'Vehicle',
  CHARGING_POINT: 'Charger',
  PARKING_SPACE: 'Parking bay',
  HUB_FACILITY: 'Hub facility',
};

export const ISSUE_TYPES = {
  VEHICLE: ['Mechanical damage', 'Flat tyre', 'Brakes not working', 'Lock not working', 'Battery or display fault', 'Other'],
  CHARGING_POINT: ['Port not responding', 'Cable or connector damaged', 'Display error', 'Charging stops early', 'Other'],
  PARKING_SPACE: ['Bay blocked', 'Bay sensor not detecting', 'Gate not opening', 'Damaged surface or markings', 'Other'],
  HUB_FACILITY: ['Lighting', 'Signage', 'Safety hazard', 'Other'],
};

// Status → label/colour used in 27 ("Review", "Received", "Fixed", "Closed").
export const REPORT_STATUS = {
  REPORTED: { label: 'Received', className: 'text-hub-charging' },
  ASSIGNED: { label: 'Review', className: 'text-hub-queued' },
  IN_PROGRESS: { label: 'Review', className: 'text-hub-queued' },
  RESOLVED: { label: 'Fixed', className: 'text-hub-available' },
  CLOSED: { label: 'Closed', className: 'text-hub-ink-subtle' },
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

export const listReports = () => [...load(REPORTS, [])].sort((a, b) => b.createdAt - a.createdAt);

export function validateReport(fields) {
  const errors = {};
  if (!fields.equipmentId) errors.equipment = 'Equipment is required.';
  if (!fields.hubId) errors.hub = 'Location is required.';
  if (!fields.issueType) errors.issueType = 'Issue type is required.';
  if (!fields.description?.trim()) errors.description = 'Description is required.';
  else if (fields.description.trim().length < 10) errors.description = 'Add a few more details (at least 10 characters).';
  return errors;
}

// POST /incidents/reports — throws ConnectionError when offline (the form keeps the draft).
export async function submitReport(fields, photos) {
  saveDraft(fields);
  setDraftPhotos(photos);
  await simulateRequest(400);
  const all = load(REPORTS, []);
  const report = {
    id: `IR-${2049 + all.length}`,
    targetType: fields.targetType,
    equipmentId: fields.equipmentId,
    equipmentName: fields.equipmentName,
    hubId: fields.hubId,
    hubName: fields.hubName,
    issueType: fields.issueType,
    description: fields.description.trim(),
    photoNames: photos.map((p) => p.name),
    createdAt: Date.now(),
    status: 'REPORTED',
  };
  save(REPORTS, [report, ...all]);
  clearDraft();
  pushNotification({
    title: 'Incident reported',
    body: `Report ${report.id} was sent to the operations team.`,
    to: '/student/incidents/reports',
  });
  return report;
}
