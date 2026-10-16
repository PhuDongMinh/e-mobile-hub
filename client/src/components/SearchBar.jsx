import { useState } from 'react';
import Icon from './ui/Icon.jsx';

export default function SearchBar({ onLocationSelect, placeholder = 'Search your destination' }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [message, setMessage] = useState('');

  const handleSearch = async (e) => {
    e.preventDefault();
    if (!query.trim()) return;

    setIsLoading(true);
    setMessage('');
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(query)}`);
      const data = await res.json();
      setResults(data);
      if (data.length === 0) setMessage('No places found. Try another destination.');
    } catch (error) {
      console.error('Search error:', error);
      setMessage('Search is unavailable. Check your connection and try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleSelect = (item) => {
    const label = item.display_name.split(',').slice(0, 2).join(',').trim();
    setQuery(label);
    setResults([]);
    onLocationSelect?.({ lat: parseFloat(item.lat), lng: parseFloat(item.lon), label });
  };

  const useCurrentLocation = () => {
    if (!navigator.geolocation) {
      setMessage('Location is not available on this device.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setQuery('Current location');
        setResults([]);
        setMessage('');
        onLocationSelect?.({ lat: coords.latitude, lng: coords.longitude, label: 'Current location' });
      },
      () => setMessage('Allow location access to search near you.'),
    );
  };

  return (
    <div className="relative w-full">
      <form
        onSubmit={handleSearch}
        className="flex w-full items-center gap-2 rounded-full border border-hub-border bg-hub-surface py-1.5 pr-1.5 pl-3.5 focus-within:border-hub-primary-deep"
      >
        <Icon name="search" size={18} className="text-hub-ink" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={isLoading ? 'Searching…' : placeholder}
          aria-label="Destination"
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

      {(results.length > 0 || message) && (
        <ul className="absolute z-30 mt-1 max-h-60 w-full overflow-auto rounded-2xl border border-hub-border bg-hub-surface py-1 shadow-hub-card">
          {results.map((item) => (
            <li key={item.place_id}>
              <button
                type="button"
                onClick={() => handleSelect(item)}
                className="w-full cursor-pointer px-4 py-2 text-left text-sm text-hub-ink active:bg-hub-map"
              >
                {item.display_name}
              </button>
            </li>
          ))}
          {message && <li className="px-4 py-2 text-sm text-hub-ink-muted">{message}</li>}
        </ul>
      )}
    </div>
  );
}
