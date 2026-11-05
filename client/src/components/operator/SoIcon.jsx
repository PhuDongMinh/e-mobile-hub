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
import check from '../../assets/so/check.svg';
import chevronDown from '../../assets/so/chevron-down.svg';
import circleAlert from '../../assets/so/circle-alert.svg';
import circleCheckBig from '../../assets/so/circle-check-big.svg';
import clipboardCheck from '../../assets/so/clipboard-check.svg';
import externalLink from '../../assets/so/external-link.svg';
import info from '../../assets/so/info.svg';
import mapPin from '../../assets/so/map-pin.svg';
import plugZap from '../../assets/so/plug-zap.svg';
import shieldAlert from '../../assets/so/shield-alert.svg';
import truck from '../../assets/so/truck.svg';
import userCog from '../../assets/so/user-cog.svg';
import zoomIn from '../../assets/so/zoom-in.svg';

const ICONS = {
  'arrow-left-right': arrowLeftRight,
  'arrow-right': arrowRight,
  'battery-charging': batteryCharging,
  bell,
  bike,
  'building-2': building2,
  check,
  'chevron-down': chevronDown,
  'chevron-left': chevronLeft,
  'chevron-right': chevronRight,
  'circle-alert': circleAlert,
  'circle-check-big': circleCheckBig,
  'clipboard-check': clipboardCheck,
  'external-link': externalLink,
  'flask-conical': flaskConical,
  info,
  'layout-dashboard': layoutDashboard,
  'map-pin': mapPin,
  'plug-zap': plugZap,
  'scroll-text': scrollText,
  search,
  'shield-alert': shieldAlert,
  'triangle-alert': triangleAlert,
  truck,
  'user-cog': userCog,
  'user-round': userRound,
  'zoom-in': zoomIn,
};

// Lucide icons exported from the SO Figma file; masked like ui/Icon so they take the text color.
export default function SoIcon({ name, size = 16, className = '' }) {
  const mask = `url("${ICONS[name]}") center / contain no-repeat`;
  return <span aria-hidden className={`inline-block shrink-0 bg-current ${className}`} style={{ width: size, height: size, mask, WebkitMask: mask }} />;
}
