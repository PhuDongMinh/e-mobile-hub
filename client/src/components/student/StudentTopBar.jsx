import { Link } from 'react-router-dom';
import backButton from '../../assets/figma/back-button.svg';
import brandDot from '../../assets/figma/brand-dot.svg';
import Icon from '../ui/Icon.jsx';

export default function StudentTopBar({ title = 'Hub Explorer', onBack }) {
  return (
    <header className="flex h-14 shrink-0 items-center justify-between bg-hub-surface pr-3 pl-4">
      {onBack ? (
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full bg-hub-primary active:bg-hub-primary-active"
        >
          <img src={backButton} alt="" width="20" height="20" />
        </button>
      ) : (
        <img src={brandDot} alt="" width="28" height="28" className="shrink-0" />
      )}
      <h1 className="min-w-0 flex-1 truncate px-2 text-center font-display text-lg leading-[1.25] font-semibold text-hub-ink">
        {title}
      </h1>
      <div className="flex shrink-0 items-center gap-3 text-hub-ink">
        <Icon name="help" size={20} label="Help" />
        <Link to="/student/profile" aria-label="Profile" className="flex">
          <Icon name="profile" size={20} />
        </Link>
      </div>
    </header>
  );
}
