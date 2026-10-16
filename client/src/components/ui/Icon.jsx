import activity from '../../assets/icons/activity.svg';
import bike from '../../assets/icons/bike.svg';
import charger from '../../assets/icons/charger.svg';
import explore from '../../assets/icons/explore.svg';
import filter from '../../assets/icons/filter.svg';
import help from '../../assets/icons/help.svg';
import location from '../../assets/icons/location.svg';
import parking from '../../assets/icons/parking.svg';
import profile from '../../assets/icons/profile.svg';
import reservations from '../../assets/icons/reservations.svg';
import search from '../../assets/icons/search.svg';
import trip from '../../assets/icons/trip.svg';

const ICONS = { activity, bike, charger, explore, filter, help, location, parking, profile, reservations, search, trip };

// The SVGs are drawn in black; masking them lets the icon take the parent's text color (e.g. active nav item).
export default function Icon({ name, size = 24, className = '', label }) {
  // Quoted: Vite inlines small SVGs as data URIs that contain single quotes, which an unquoted url() rejects.
  const mask = `url("${ICONS[name]}") center / contain no-repeat`;

  return (
    <span
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={`inline-block shrink-0 bg-current ${className}`}
      style={{ width: size, height: size, mask, WebkitMask: mask }}
    />
  );
}
