import arrowLeftRight from '../../assets/so/arrow-left-right.svg';
import arrowRight from '../../assets/so/arrow-right.svg';
import batteryCharging from '../../assets/so/battery-charging.svg';
import bell from '../../assets/so/bell.svg';
import bike from '../../assets/so/bike.svg';
import building2 from '../../assets/so/building-2.svg';
import chevronLeft from '../../assets/so/chevron-left.svg';
import chevronRight from '../../assets/so/chevron-right.svg';
import flaskConical from '../../assets/so/flask-conical.svg';
import layoutDashboard from '../../assets/so/layout-dashboard.svg';
import scrollText from '../../assets/so/scroll-text.svg';
import search from '../../assets/so/search.svg';
import triangleAlert from '../../assets/so/triangle-alert.svg';
import userRound from '../../assets/so/user-round.svg';

const ICONS = {
  'arrow-left-right': arrowLeftRight,
  'arrow-right': arrowRight,
  'battery-charging': batteryCharging,
  bell,
  bike,
  'building-2': building2,
  'chevron-left': chevronLeft,
  'chevron-right': chevronRight,
  'flask-conical': flaskConical,
  'layout-dashboard': layoutDashboard,
  'scroll-text': scrollText,
  search,
  'triangle-alert': triangleAlert,
  'user-round': userRound,
};

// Lucide icons exported from the SO Figma file; masked like ui/Icon so they take the text color.
export default function SoIcon({ name, size = 16, className = '' }) {
  const mask = `url("${ICONS[name]}") center / contain no-repeat`;
  return <span aria-hidden className={`inline-block shrink-0 bg-current ${className}`} style={{ width: size, height: size, mask, WebkitMask: mask }} />;
}
