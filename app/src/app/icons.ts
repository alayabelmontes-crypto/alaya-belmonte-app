import { addIcons } from 'ionicons';
import {
  alertCircleOutline,
  chevronForwardOutline,
  ellipsisHorizontalOutline,
  homeOutline,
  hourglassOutline,
  logInOutline,
  logOutOutline,
  personCircleOutline,
  shieldCheckmarkOutline,
} from 'ionicons/icons';

/** Registers only the icons the app uses (keeps the bundle small). */
export function registerIcons(): void {
  addIcons({
    'alert-circle-outline': alertCircleOutline,
    'chevron-forward-outline': chevronForwardOutline,
    'ellipsis-horizontal-outline': ellipsisHorizontalOutline,
    'home-outline': homeOutline,
    'hourglass-outline': hourglassOutline,
    'log-in-outline': logInOutline,
    'log-out-outline': logOutOutline,
    'person-circle-outline': personCircleOutline,
    'shield-checkmark-outline': shieldCheckmarkOutline,
  });
}
