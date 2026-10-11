import { useState } from 'react';

export default function SearchBar({ onLocationSelect }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [isLoading, setIsLoading] = useState(false);

  const handleSearch = async (e) => {
    e.preventDefault();
    if (!query.trim()) return;

    setIsLoading(true);
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}`);
      const data = await res.json();
      setResults(data);
    } catch (error) {
      console.error("Search error:", error);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSelect = (item) => {
    setQuery(item.display_name);
    setResults([]);
    if (onLocationSelect) {
      onLocationSelect({
        lat: parseFloat(item.lat),
        lng: parseFloat(item.lon),
        label: item.display_name
      });
    }
  };

  return (
    <div className="relative w-full max-w-md z-50">
      <form onSubmit={handleSearch} className="relative flex items-center">
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Nhập địa điểm tìm kiếm..."
          className="w-full px-4 py-2 border border-gray-300 rounded-l-md shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        <button 
          type="submit" 
          disabled={isLoading}
          className="px-4 py-2 bg-blue-500 text-white rounded-r-md hover:bg-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-500 min-w-[80px]"
        >
          {isLoading ? 'Đang tìm...' : 'Tìm kiếm'}
        </button>
      </form>

      {results.length > 0 && (
        <ul className="absolute z-10 w-full mt-1 bg-white border border-gray-200 rounded-md shadow-lg max-h-60 overflow-auto">
          {results.map((item, idx) => (
            <li 
              key={idx} 
              onClick={() => handleSelect(item)}
              className="px-4 py-2 hover:bg-blue-50 cursor-pointer text-sm border-b last:border-b-0 text-gray-700"
            >
              {item.display_name}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
