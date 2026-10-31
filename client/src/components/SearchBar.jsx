import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { UNIVERSITY_VILLAGE_BOUNDS as AREA, distanceMeters, formatDistance, isInUniversityVillage } from '../services/hubService.js';
import Icon from './ui/Icon.jsx';

// Nominatim allows ~1 request/second: only query after the user pauses typing.
const DEBOUNCE_MS = 400;
const MIN_QUERY = 2;
const MAX_HUBS = 3;
const MAX_RECENT = 5;
const MAX_RESULTS = 8;
const RECENT_KEY = 'emh.recentDestinations';
const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';
// Places are searched only inside the University Village (Nominatim viewbox = left,top,right,bottom).
const VILLAGE_VIEWBOX = `${AREA.minLng},${AREA.maxLat},${AREA.maxLng},${AREA.minLat}`;

// "Ký túc xá" → "ky tuc xa", so typing without accents still matches hub names.
const fold = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();

function readRecent() {
  try {
    // Older entries may point outside the service area; hide them.
    return (JSON.parse(localStorage.getItem(RECENT_KEY)) ?? []).filter((p) => isInUniversityVillage(p.lat, p.lng));
  } catch {
    return [];
  }
}

function saveRecent(place) {
  try {
    const next = [place, ...readRecent().filter((p) => p.title !== place.title)].slice(0, MAX_RECENT);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // Storage unavailable (private mode): suggestions still work, only history is skipped.
  }
}

// Nominatim result → { title, subtitle, lat, lng }
function toPlace(item) {
  const a = item.address ?? {};
  const title = item.name || item.display_name.split(',')[0];
  const street = [a.house_number, a.road].filter(Boolean).join(' ');
  const subtitle = [street, a.suburb || a.quarter, a.city_district || a.city]
    .filter(Boolean)
    .filter((part) => part !== title)
    .join(', ');
  return { key: `osm-${item.place_id}`, kind: 'place', title, subtitle, lat: Number(item.lat), lng: Number(item.lon) };
}

async function searchPlaces(q, limit, signal) {
  const params = new URLSearchParams({
    format: 'jsonv2',
    limit: String(limit),
    addressdetails: '1',
    countrycodes: 'vn',
    'accept-language': 'vi',
    viewbox: VILLAGE_VIEWBOX,
    bounded: '1',
    q,
  });
  const res = await fetch(`${NOMINATIM_URL}?${params}`, { signal });
  if (!res.ok) throw new Error(`Place search failed (${res.status})`);
  return (await res.json()).map(toPlace).filter((p) => isInUniversityVillage(p.lat, p.lng));
}

// Looser versions of a query for the Search button: without accents, then dropping trailing words
// ("thu vien trung tam abc" → "thu vien trung tam" → "thu vien trung").
function relaxedQueries(q) {
  const variants = [];
  const folded = fold(q);
  if (folded !== q.toLowerCase()) variants.push(folded);
  const words = folded.split(/\s+/).filter(Boolean);
  for (let n = words.length - 1; n >= 2 && variants.length < 3; n -= 1) variants.push(words.slice(0, n).join(' '));
  return [...new Set(variants)].filter((v) => v.length >= MIN_QUERY);
}

const hubToItem = (h) => ({
  key: `hub-${h.id}`,
  kind: 'hub',
  title: h.name,
  subtitle: h.address ? `Hub · ${h.address}` : 'Hub',
  lat: h.latitude,
  lng: h.longitude,
});

// Bolds the part of the label that matches what was typed (accent-insensitive).
function Highlight({ text, query }) {
  const q = fold(query);
  const i = q ? fold(text).indexOf(q) : -1;
  if (i < 0) return text;
  return (
    <>
      {text.slice(0, i)}
      <strong className="font-semibold">{text.slice(i, i + q.length)}</strong>
      {text.slice(i + q.length)}
    </>
  );
}

function PinGlyph({ className = '' }) {
  return (
    <svg width="12" height="15" viewBox="0 0 24 30" aria-hidden="true" className={className}>
      <path
        fill="currentColor"
        d="M12 0C5.4 0 0 5.2 0 11.7 0 20.5 12 30 12 30s12-9.5 12-18.3C24 5.2 18.6 0 12 0Zm0 16a4.3 4.3 0 1 1 0-8.6 4.3 4.3 0 0 1 0 8.6Z"
      />
    </svg>
  );
}

const KIND_ICON = { hub: 'bike', place: 'location', recent: 'activity' };

// value: label shown in the box when the parent sets or swaps the place (route planner).
// compact: 40px field without the search icon, used for the start / destination pair.
// showSubmit: green Search button (Figma 00A … / Destination Search) that lists the closest
//   places when typing gave no suggestion; origin is used for the distance on each result.
export default function SearchBar({
  onLocationSelect,
  onClear,
  hubs = [],
  placeholder = 'Search your destination',
  value,
  ariaLabel = 'Destination',
  compact = false,
  showLocate = true,
  showSubmit = false,
  origin = null,
  listClassName = 'w-full',
}) {
  const [query, setQuery] = useState('');
  const [places, setPlaces] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [recent, setRecent] = useState(readRecent);
  // Search-button results: { query, status: 'loading' | 'ready' | 'error', items, exact }
  const [results, setResults] = useState(null);
  // Only text the student typed is looked up; a label set by the parent (swap, saved place) is not.
  const [typed, setTyped] = useState(false);
  const boxRef = useRef(null);
  const searchAbort = useRef(null);
  const listId = useId();

  useEffect(() => {
    if (value === undefined) return;
    setQuery(value ?? '');
    setTyped(false);
  }, [value]);

  const trimmed = query.trim();

  // Hubs whose name or address contains the typed text — instant, no network.
  const hubMatches = useMemo(() => {
    if (trimmed.length < MIN_QUERY) return [];
    const q = fold(trimmed);
    return hubs
      .filter((h) => fold(h.name).includes(q) || fold(h.address).includes(q))
      .slice(0, MAX_HUBS)
      .map(hubToItem);
  }, [hubs, trimmed]);

  // Debounced place lookup; a newer keystroke aborts the previous request.
  useEffect(() => {
    if (!typed || trimmed.length < MIN_QUERY) {
      setPlaces([]);
      setIsLoading(false);
      setMessage('');
      return undefined;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setIsLoading(true);
      setMessage('');
      try {
        setPlaces(await searchPlaces(trimmed, 5, controller.signal));
      } catch (error) {
        if (error.name === 'AbortError') return;
        setPlaces([]);
        setMessage('Search is unavailable. Check your connection and try again.');
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [trimmed, typed]);

  useEffect(() => () => searchAbort.current?.abort(), []);

  const suggestions = trimmed.length < MIN_QUERY ? recent.map((p) => ({ ...p, kind: 'recent' })) : [...hubMatches, ...places];
  // Whichever list is on screen drives the keyboard navigation.
  const items = results ? results.items : suggestions;

  useEffect(() => setActive(-1), [trimmed, results]);

  // Close the list when tapping anywhere else.
  useEffect(() => {
    const close = (e) => !boxRef.current?.contains(e.target) && setOpen(false);
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, []);

  const choose = (item) => {
    const place = { key: item.key, title: item.title, subtitle: item.subtitle, lat: item.lat, lng: item.lng };
    setQuery(item.title);
    setTyped(false);
    setOpen(false);
    setResults(null);
    saveRecent(place);
    setRecent(readRecent());
    onLocationSelect?.({ lat: item.lat, lng: item.lng, label: item.title });
  };

  // Search button / Enter: a wider lookup that falls back to looser queries and loosely matching hubs.
  const runSearch = async () => {
    const q = trimmed;
    if (q.length < MIN_QUERY) return;
    searchAbort.current?.abort();
    const controller = new AbortController();
    searchAbort.current = controller;
    setOpen(true);
    setResults({ query: q, status: 'loading', items: [], exact: true });
    try {
      let found = await searchPlaces(q, MAX_RESULTS, controller.signal);
      const exact = found.length > 0;
      for (const variant of exact ? [] : relaxedQueries(q)) {
        found = await searchPlaces(variant, MAX_RESULTS, controller.signal);
        if (found.length) break;
      }
      // A hub counts as similar when at least half of the typed words appear as whole words in it.
      const tokens = fold(q).split(/\s+/).filter((t) => t.length >= 2);
      const looseHubs = hubs
        .filter((h) => {
          const words = new Set(fold(`${h.name} ${h.address ?? ''}`).split(/[^a-z0-9]+/));
          return tokens.length > 0 && tokens.filter((t) => words.has(t)).length >= Math.ceil(tokens.length / 2);
        })
        .map(hubToItem);
      const seen = new Set();
      const merged = [...looseHubs, ...found]
        .filter((item) => !seen.has(item.key) && seen.add(item.key))
        .slice(0, MAX_RESULTS)
        .map((item) => ({
          ...item,
          distance: origin && Number.isFinite(item.lat) ? formatDistance(distanceMeters(origin, item)) : null,
        }));
      setResults({ query: q, status: 'ready', items: merged, exact: exact || merged.length === 0 });
    } catch (error) {
      if (error.name === 'AbortError') return;
      setResults({ query: q, status: 'error', items: [], exact: true });
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Escape') {
      setOpen(false);
      return;
    }
    if (!open || items.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => (i + 1) % items.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => (i <= 0 ? items.length - 1 : i - 1));
    }
  };

  // Enter picks the highlighted row; otherwise it runs the full search (Search button)
  // or, for bars without one, picks the first suggestion.
  const handleSubmit = (e) => {
    e.preventDefault();
    if (open && active >= 0 && items[active]) {
      choose(items[active]);
      return;
    }
    if (showSubmit) {
      runSearch();
      return;
    }
    const pick = suggestions[0];
    if (pick) choose(pick);
  };

  const useCurrentLocation = () => {
    if (!navigator.geolocation) {
      setMessage('Location is not available on this device.');
      setOpen(true);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (!isInUniversityVillage(coords.latitude, coords.longitude)) {
          setMessage('Your location is outside the University Village service area.');
          setOpen(true);
          return;
        }
        setQuery('Current location');
        setTyped(false);
        setOpen(false);
        setMessage('');
        onLocationSelect?.({ lat: coords.latitude, lng: coords.longitude, label: 'Current location' });
      },
      () => {
        setMessage('Allow location access to search near you.');
        setOpen(true);
      },
    );
  };

  const showEmpty = !results && trimmed.length >= MIN_QUERY && !isLoading && !message && suggestions.length === 0;
  const showList = open && (results || suggestions.length > 0 || isLoading || message || showEmpty);

  const renderSuggestion = (item, i) => (
    <li key={item.key} id={`${listId}-${i}`} role="option" aria-selected={i === active}>
      <button
        type="button"
        onClick={() => choose(item)}
        onPointerEnter={() => setActive(i)}
        className={`flex w-full cursor-pointer items-start gap-3 px-4 py-2 text-left ${i === active ? 'bg-hub-map' : ''}`}
      >
        <Icon name={KIND_ICON[item.kind]} size={16} className="mt-0.5 text-hub-ink-muted" />
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-sm text-hub-ink">
            <Highlight text={item.title} query={trimmed} />
          </span>
          {item.subtitle && <span className="truncate text-xs text-hub-ink-muted">{item.subtitle}</span>}
        </span>
      </button>
    </li>
  );

  const renderResult = (item, i) => (
    <li key={item.key} id={`${listId}-${i}`} role="option" aria-selected={i === active}>
      <button
        type="button"
        onClick={() => choose(item)}
        onPointerEnter={() => setActive(i)}
        className={`flex w-full cursor-pointer items-center gap-3 px-3.5 py-2.5 text-left ${i === active ? 'bg-hub-map' : ''}`}
      >
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-hub-map text-hub-ink">
          {item.kind === 'hub' ? <Icon name="bike" size={16} /> : <PinGlyph />}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-sm font-medium text-hub-ink">{item.title}</span>
          {item.subtitle && <span className="truncate text-xs text-hub-ink-muted">{item.subtitle}</span>}
        </span>
        {item.distance && <span className="shrink-0 text-xs font-medium text-hub-ink-subtle">{item.distance}</span>}
      </button>
    </li>
  );

  return (
    <div ref={boxRef} className="relative w-full">
      <form
        onSubmit={handleSubmit}
        className={`flex w-full items-center gap-2 rounded-full border bg-hub-surface pl-3.5 ${
          results ? 'border-hub-primary-deep' : 'border-hub-border'
        } focus-within:border-hub-primary-deep ${
          compact ? `h-10 ${showLocate || showSubmit ? 'pr-1' : 'pr-3.5'}` : 'py-1.5 pr-1.5'
        }`}
      >
        {!compact && <Icon name="search" size={18} className="text-hub-ink" />}
        <input
          type="search"
          enterKeyHint="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setTyped(true);
            setOpen(true);
            setResults(null);
            if (e.target.value === '') onClear?.();
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          aria-label={ariaLabel}
          role="combobox"
          aria-expanded={Boolean(showList)}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
          autoComplete="off"
          className="min-w-0 flex-1 bg-transparent text-[15px] font-medium text-hub-ink outline-none placeholder:text-hub-offline [&::-webkit-search-cancel-button]:hidden"
        />
        {showLocate && (
          <button
            type="button"
            onClick={useCurrentLocation}
            aria-label="Use my location"
            className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-hub-map text-hub-ink active:bg-hub-border"
          >
            <Icon name="location" size={16} />
          </button>
        )}
        {showSubmit && (
          <button
            type="submit"
            aria-label="Search"
            disabled={trimmed.length < MIN_QUERY}
            className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-hub-primary text-hub-ink active:bg-hub-primary-active disabled:cursor-not-allowed disabled:bg-hub-map disabled:text-hub-ink-subtle"
          >
            <Icon name="search" size={16} />
          </button>
        )}
      </form>

      {showList && (
        <ul
          id={listId}
          role="listbox"
          className={`hub-scroll absolute z-30 mt-1.5 max-h-72 ${listClassName} overflow-y-auto overscroll-contain rounded-2xl border border-hub-border bg-hub-surface shadow-hub-card ${
            results ? 'py-2' : 'py-1'
          }`}
        >
          {results ? (
            <>
              {results.status === 'loading' && <li className="px-3.5 py-2 text-sm text-hub-ink-muted">Searching…</li>}
              {results.status === 'error' && (
                <li className="px-3.5 py-2 text-sm text-hub-ink-muted">Search is unavailable. Check your connection and try again.</li>
              )}
              {results.status === 'ready' && results.items.length === 0 && (
                <li className="flex flex-col gap-1 px-3.5 py-2">
                  <span className="text-sm font-medium text-hub-ink">No places found for “{results.query}”</span>
                  <span className="text-xs text-hub-ink-muted">
                    Search covers the University Village (Thủ Đức – Dĩ An). Check the spelling, or try a landmark or street name.
                  </span>
                </li>
              )}
              {results.status === 'ready' && results.items.length > 0 && (
                <>
                  <li className="flex flex-col gap-0.5 px-3.5 pt-1 pb-1.5">
                    <span className="truncate text-[13px] font-medium text-hub-ink">Results for “{results.query}”</span>
                    {!results.exact && (
                      <span className="text-xs text-hub-ink-subtle">No exact match — showing the closest places</span>
                    )}
                  </li>
                  {results.items.map(renderResult)}
                </>
              )}
            </>
          ) : (
            <>
              {trimmed.length < MIN_QUERY && suggestions.length > 0 && (
                <li className="px-4 pt-1.5 pb-1 text-xs font-medium text-hub-ink-subtle">Recent destinations</li>
              )}
              {suggestions.map(renderSuggestion)}
              {isLoading && <li className="px-4 py-2 text-sm text-hub-ink-muted">Searching…</li>}
              {showEmpty && (
                <li className="px-4 py-2 text-sm text-hub-ink-muted">
                  {showSubmit ? 'No suggestions. Tap Search to look for similar places.' : 'No places found in the University Village.'}
                </li>
              )}
              {message && <li className="px-4 py-2 text-sm text-hub-ink-muted">{message}</li>}
            </>
          )}
        </ul>
      )}
    </div>
  );
}
