import { Link, useNavigate } from 'react-router-dom';
import { APP_ROUTES } from '../../app/routes.js';
import backButton from '../../assets/figma/back-button.svg';
import Icon from '../ui/Icon.jsx';

// CHANGED: Always render synchronized green "<" back button (with fallback navigate(-1) -> APP_ROUTES.SEARCH)
// and wire "?" Help icon to APP_ROUTES.INCIDENTS (/student/incidents)
export default function StudentTopBar({ title = 'Hub Explorer', onBack }) {
  const navigate = useNavigate();
  const handleBack =
    onBack ??
    (() => {
      if (window.history.length > 1) navigate(-1);
      else navigate(APP_ROUTES.SEARCH);
    });

  return (
    <header className="flex h-14 shrink-0 items-center justify-between bg-hub-surface pr-3 pl-4">
      <button
        type="button"
        onClick={handleBack}
        aria-label="Back"
        className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full bg-hub-primary active:bg-hub-primary-active"
      >
        <img src={backButton} alt="" width="20" height="20" />
      </button>
      <h1 className="min-w-0 flex-1 truncate px-2 text-center font-display text-lg leading-[1.25] font-semibold text-hub-ink">
        {title}
      </h1>
      <div className="flex shrink-0 items-center gap-3 text-hub-ink">
        <Link to={APP_ROUTES.INCIDENTS} aria-label="Help and report incident" className="flex">
          <Icon name="help" size={20} />
        </Link>
        <Link to={APP_ROUTES.PROFILE} aria-label="Profile" className="flex">
          <Icon name="profile" size={20} />
        </Link>
      </div>
    </header>
  );
}
