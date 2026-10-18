import { useEffect, useMemo, useRef, useState } from 'react';
import Icon from './ui/Icon.jsx';

// Nominatim allows ~1 request/second: only query after the user pauses typing.
const DEBOUNCE_MS = 400;
const MIN_QUERY = 2;
const MAX_HUBS = 3;
const MAX_RECENT = 5;
const RECENT_KEY = 'emh.recentDestinations';
// Ho Chi Minh City area (lng/lat box) — results here rank first, others are still allowed.
const HCMC_VIEWBOX = '106.55,10.95,106.85,10.70';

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
    return JSON.parse(localStorage.getItem(RECENT_KEY)) ?? [];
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
  const subtitle = [street, a.suburb || a.quarter, a.city_district]
    .filter(Boolean)
    .filter((part) => part !== title)
    .join(', ');
  return { key: `osm-${item.place_id}`, kind: 'place', title, subtitle, lat: Number(item.lat), lng: Number(item.lon) };
}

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

const KIND_ICON = { hub: 'bike', place: 'location', recent: 'activity' };

export default function SearchBar({ onLocationSelect, hubs = [], placeholder = 'Search your destination' }) {
  const [query, setQuery] = useState('');
  const [places, setPlaces] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [recent, setRecent] = useState(readRecent);
  const boxRef = useRef(null);

  const trimmed = query.trim();

  // Hubs whose name or address contains the typed text — instant, no network.
  const hubMatches = useMemo(() => {
    if (trimmed.length < MIN_QUERY) return [];
    const q = fold(trimmed);
    return hubs
      .filter((h) => fold(h.name).includes(q) || fold(h.address).includes(q))
      .slice(0, MAX_HUBS)
      .map((h) => ({
        key: `hub-${h.id}`,
        kind: 'hub',
        title: h.name,
        subtitle: h.address ? `Hub · ${h.address}` : 'Hub',
        lat: h.latitude,
        lng: h.longitude,
      }));
  }, [hubs, trimmed]);

  // Debounced place lookup; a newer keystroke aborts the previous request.
  useEffect(() => {
    if (trimmed.length < MIN_QUERY) {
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
        const params = new URLSearchParams({
          format: 'jsonv2',
          limit: '5',
          addressdetails: '1',
          countrycodes: 'vn',
          'accept-language': 'vi',
          viewbox: HCMC_VIEWBOX,
          q: trimmed,
        });
        const res = await fetch(`https://nominatim.openstreetmap.org/search?${params}`, { signal: controller.signal });
        setPlaces((await res.json()).map(toPlace));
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
  }, [trimmed]);

  const suggestions = trimmed.length < MIN_QUERY ? recent.map((p) => ({ ...p, kind: 'recent' })) : [...hubMatches, ...places];

  useEffect(() => setActive(-1), [trimmed]);

  // Close the list when tapping anywhere else.
  useEffect(() => {
    const close = (e) => !boxRef.current?.contains(e.target) && setOpen(false);
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, []);

  const choose = (item) => {
    const place = { key: item.key, title: item.title, subtitle: item.subtitle, lat: item.lat, lng: item.lng };
    setQuery(item.title);
    setOpen(false);
    saveRecent(place);
    setRecent(readRecent());
    onLocationSelect?.({ lat: item.lat, lng: item.lng, label: item.title });
  };

  const handleKeyDown = (e) => {
    if (!open || suggestions.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => (i + 1) % suggestions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => (i <= 0 ? suggestions.length - 1 : i - 1));
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  // Enter picks the highlighted suggestion, or the first one.
  const handleSubmit = (e) => {
    e.preventDefault();
    const pick = suggestions[active] ?? suggestions[0];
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
        setQuery('Current location');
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

  const showEmpty = trimmed.length >= MIN_QUERY && !isLoading && !message && suggestions.length === 0;
  const showList = open && (suggestions.length > 0 || isLoading || message || showEmpty);

  return (
    <div ref={boxRef} className="relative w-full">
      <form
        onSubmit={handleSubmit}
        className="flex w-full items-center gap-2 rounded-full border border-hub-border bg-hub-surface py-1.5 pr-1.5 pl-3.5 focus-within:border-hub-primary-deep"
      >
        <Icon name="search" size={18} className="text-hub-ink" />
        <input
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          aria-label="Destination"
          role="combobox"
          aria-expanded={Boolean(showList)}
          aria-controls="destination-suggestions"
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? `suggestion-${active}` : undefined}
          autoComplete="off"
          className="min-w-0 flex-1 bg-transparent text-[15px] font-medium text-hub-ink outline-none placeholder:text-hub-offline"
        />
        <button
          type="button"
          onClick={useCurrentLocation}
          aria-label="Use my location"
          className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-hub-map text-hub-ink active:bg-hub-border"
        >
          <Icon name="location" size={16} />
        </button>
      </form>

      {showList && (
        <ul
          id="destination-suggestions"
          role="listbox"
          className="absolute z-30 mt-1 max-h-72 w-full overflow-auto rounded-2xl border border-hub-border bg-hub-surface py-1 shadow-hub-card"
        >
          {trimmed.length < MIN_QUERY && suggestions.length > 0 && (
            <li className="px-4 pt-1.5 pb-1 text-xs font-medium text-hub-ink-subtle">Recent destinations</li>
          )}
          {suggestions.map((item, i) => (
            <li key={item.key} id={`suggestion-${i}`} role="option" aria-selected={i === active}>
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
          ))}
          {isLoading && <li className="px-4 py-2 text-sm text-hub-ink-muted">Searching…</li>}
          {showEmpty && <li className="px-4 py-2 text-sm text-hub-ink-muted">No places found. Try another destination.</li>}
          {message && <li className="px-4 py-2 text-sm text-hub-ink-muted">{message}</li>}
        </ul>
      )}
    </div>
  );
}
