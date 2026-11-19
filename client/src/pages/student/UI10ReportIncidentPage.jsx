import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { PageBody, PageHeading } from '../../components/student/Blocks.jsx';
import StudentTopBar from '../../components/student/StudentTopBar.jsx';
import Button from '../../components/ui/Button.jsx';
import SelectField from '../../components/ui/SelectField.jsx';
import Toast from '../../components/ui/Toast.jsx';
import { fetchHubResources, vehicleType } from '../../services/hubService.js';
import {
  ISSUE_TYPES,
  MAX_PHOTOS,
  TARGET_TYPES,
  getDraft,
  getDraftPhotos,
  saveDraft,
  setDraftPhotos,
  submitReport,
  validateReport,
} from '../../services/incidentService.js';

const EMPTY = { equipment: '', hubId: '', issueType: '', description: '' };
const ACCEPTED = ['image/jpeg', 'image/png'];

// All reportable equipment, as select options grouped by type. value = "TYPE:id".
function buildEquipment({ vehicles, charging, parking }) {
  return [
    ...vehicles.map((v) => ({ type: 'VEHICLE', id: v.id, hubId: v.currentHubId, name: `${vehicleType(v).label} ${v.code}` })),
    ...charging.map((c) => ({ type: 'CHARGING_POINT', id: c.id, hubId: c.hubId, name: `Charger ${c.code}` })),
    ...parking.map((p) => ({ type: 'PARKING_SPACE', id: p.id, hubId: p.hubId, name: `Parking bay ${p.slotNumber}` })),
  ];
}

// 26 — Incident Report (Default · Validation Error · Draft Preserved).
export default function UI10ReportIncidentPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const fileInput = useRef(null);
  const descriptionId = useId();
  const [data, setData] = useState(null);
  const [status, setStatus] = useState('loading');
  const [fields, setFields] = useState(() => {
    const draft = getDraft();
    if (draft) return { ...EMPTY, ...draft };
    const type = params.get('type');
    const equipment = params.get('equipment');
    return { ...EMPTY, equipment: type && equipment ? `${type}:${equipment}` : '', hubId: params.get('hub') ?? '' };
  });
  const [photos, setPhotos] = useState(getDraftPhotos);
  const [photoError, setPhotoError] = useState(null);
  const [submitted, setSubmitted] = useState(false);
  const [failed, setFailed] = useState(false);
  const [submitError, setSubmitError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setStatus('loading');
    try {
      const resources = await fetchHubResources();
      setData({ hubs: resources.hubs, equipment: buildEquipment(resources) });
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // The draft is kept while typing, so a failed submission or a detour never loses it.
  useEffect(() => {
    if (Object.values(fields).some(Boolean)) saveDraft(fields);
  }, [fields]);
  useEffect(() => setDraftPhotos(photos), [photos]);

  const [type, equipmentId] = fields.equipment ? fields.equipment.split(':') : [null, null];
  const equipment = data?.equipment.find((e) => e.type === type && e.id === equipmentId) ?? null;
  const hub = data?.hubs.find((h) => h.id === fields.hubId) ?? null;

  const equipmentOptions = useMemo(() => {
    if (!data) return [];
    const list = fields.hubId ? data.equipment.filter((e) => e.hubId === fields.hubId) : data.equipment;
    return Object.entries(TARGET_TYPES)
      .map(([t, label]) => ({
        group: label,
        options: list.filter((e) => e.type === t).map((e) => ({ value: `${e.type}:${e.id}`, label: e.name })),
      }))
      .filter((g) => g.options.length);
  }, [data, fields.hubId]);

  const report = {
    targetType: type,
    equipmentId,
    equipmentName: equipment?.name,
    hubId: fields.hubId,
    hubName: hub?.name,
    issueType: fields.issueType,
    description: fields.description,
  };
  const errors = submitted ? validateReport(report) : {};
  const hasErrors = Object.keys(errors).length > 0;

  const set = (patch) => {
    setFields((f) => ({ ...f, ...patch }));
    setFailed(false);
    setSubmitError(null);
  };

  const chooseEquipment = (value) => {
    const [t, id] = value.split(':');
    const item = data.equipment.find((e) => e.type === t && e.id === id);
    // Picking equipment fills in where it is; the issue list depends on the equipment type.
    set({ equipment: value, hubId: item?.hubId ?? fields.hubId, issueType: ISSUE_TYPES[t]?.includes(fields.issueType) ? fields.issueType : '' });
  };

  const addPhotos = (fileList) => {
    const files = [...fileList];
    const valid = files.filter((f) => ACCEPTED.includes(f.type));
    const next = [...photos, ...valid].slice(0, MAX_PHOTOS);
    setPhotos(next);
    setPhotoError(
      valid.length < files.length ? 'Only JPG or PNG photos can be attached.' : photos.length + valid.length > MAX_PHOTOS ? `You can attach up to ${MAX_PHOTOS} photos.` : null,
    );
  };

  const submit = async () => {
    setSubmitted(true);
    if (Object.keys(validateReport(report)).length) return;
    setSubmitting(true);
    setFailed(false);
    setSubmitError(null);
    try {
      const saved = await submitReport(report, photos);
      navigate('/student/result', {
        replace: true,
        state: {
          kind: 'incident',
          outcome: 'success',
          heading: 'Incident reported',
          body: `Report ${saved.id} was sent to the operations team.`,
          note: 'You can review the details at any time.',
          primary: { label: 'View report history', to: '/student/incidents/reports' },
        },
      });
    } catch (error) {
      if (!error?.status) {
        setFailed(true);
      } else if (error.status >= 400 && error.status < 500) {
        setSubmitError(error.message || 'Unable to submit report for this equipment.');
      } else {
        navigate('/student/result', {
          state: {
            kind: 'incident',
            outcome: 'failure',
            heading: 'Couldn’t submit report',
            body: 'Your description and photos are saved on this device.',
            note: 'Nothing you entered has been lost.',
            primary: { label: 'Try again', to: '/student/incidents' },
          },
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const subtitle = failed
    ? 'Submission failed — your draft and photos are still here.'
    : submitError
      ? submitError
      : hasErrors
        ? 'Fix the highlighted fields before submitting.'
        : 'Help the operations team locate and fix the problem.';

  return (
    <>
      <StudentTopBar title="Report incident" onBack={() => navigate(-1)} />
      <PageBody>
        <PageHeading title="Report equipment issue" subtitle={subtitle} subtitleTone={failed || submitError || hasErrors ? 'danger' : 'muted'} />
        {failed && <Toast>Connection error. Try again when you’re online.</Toast>}
        {submitError && <Toast>{submitError}</Toast>}
        {status === 'error' && (
          <>
            <Toast>Couldn’t load hubs and equipment</Toast>
            <Button size="sm" onClick={load}>
              Try again
            </Button>
          </>
        )}

        <SelectField
          label="EQUIPMENT"
          placeholder={status === 'loading' ? 'Loading equipment…' : 'Select vehicle, charger or parking bay'}
          value={fields.equipment}
          error={errors.equipment}
          disabled={!data}
          onChange={(e) => chooseEquipment(e.target.value)}
          options={equipmentOptions}
        />
        <SelectField
          label="HUB / LOCATION"
          placeholder="Select where the issue happened"
          value={fields.hubId}
          error={errors.hub}
          disabled={!data}
          onChange={(e) => set({ hubId: e.target.value, equipment: equipment && equipment.hubId !== e.target.value ? '' : fields.equipment })}
          options={(data?.hubs ?? []).map((h) => ({ value: h.id, label: h.name }))}
        />
        <SelectField
          label="ISSUE TYPE"
          placeholder={type ? 'Select a category' : 'Select equipment first'}
          value={fields.issueType}
          error={errors.issueType}
          disabled={!type}
          onChange={(e) => set({ issueType: e.target.value })}
          options={(ISSUE_TYPES[type] ?? []).map((t) => ({ value: t, label: t }))}
        />

        <div className="flex flex-col gap-1.5">
          <label htmlFor={descriptionId} className="text-xs leading-[1.3] font-medium text-hub-ink-muted">
            DESCRIPTION
          </label>
          <textarea
            id={descriptionId}
            rows={3}
            value={fields.description}
            aria-invalid={Boolean(errors.description)}
            placeholder={errors.description ? 'Describe the issue in enough detail for the maintenance team.' : 'Describe what happened, visible damage or safety risk…'}
            onChange={(e) => set({ description: e.target.value })}
            className={`w-full resize-none rounded-xl bg-hub-surface px-3.5 py-3 text-sm leading-[1.45] text-hub-ink outline-none placeholder:text-hub-ink-muted focus:border-hub-primary-deep ${
              errors.description ? 'border-2 border-hub-unavailable' : 'border border-hub-border'
            }`}
          />
          {errors.description && <p className="text-xs font-medium text-hub-unavailable">{errors.description}</p>}
        </div>

        <div className="flex flex-col gap-2 rounded-[20px] bg-hub-map p-4">
          <input
            ref={fileInput}
            type="file"
            accept={ACCEPTED.join(',')}
            multiple
            className="hidden"
            onChange={(e) => {
              addPhotos(e.target.files);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            disabled={photos.length >= MAX_PHOTOS}
            onClick={() => fileInput.current?.click()}
            className="cursor-pointer text-left text-sm font-medium text-hub-ink disabled:cursor-default disabled:text-hub-ink-muted"
          >
            {photos.length ? `${photos.length} photo${photos.length > 1 ? 's' : ''} attached${photos.length < MAX_PHOTOS ? ' · add more' : ''}` : '+  Add photos (optional)'}
          </button>
          {photos.length ? (
            <ul className="flex flex-wrap gap-1.5">
              {photos.map((p, i) => (
                <li key={`${p.name}-${i}`} className="flex items-center gap-1 rounded-full bg-hub-surface py-1 pr-1.5 pl-2.5 text-xs text-hub-ink">
                  <span className="max-w-[140px] truncate">{p.name}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${p.name}`}
                    onClick={() => setPhotos(photos.filter((_, j) => j !== i))}
                    className="cursor-pointer px-1 text-hub-ink-muted"
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-hub-ink-muted">{submitted ? 'No photo selected' : 'Attach up to 3 photos · JPG or PNG'}</p>
          )}
          {photoError && <p className="text-xs text-hub-unavailable">{photoError}</p>}
        </div>

        <Button className="!h-10" loading={submitting} disabled={status !== 'ready'} onClick={submit}>
          {failed ? 'Try again' : 'Submit incident report'}
        </Button>
      </PageBody>
    </>
  );
}
