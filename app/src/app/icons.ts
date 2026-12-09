import { addIcons } from 'ionicons';
import {
  addCircleOutline,
  alertCircleOutline,
  checkmarkCircleOutline,
  closeCircleOutline,
  peopleOutline,
  swapHorizontalOutline,
  warningOutline,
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
    'add-circle-outline': addCircleOutline,
    'alert-circle-outline': alertCircleOutline,
    'checkmark-circle-outline': checkmarkCircleOutline,
    'close-circle-outline': closeCircleOutline,
    'people-outline': peopleOutline,
    'swap-horizontal-outline': swapHorizontalOutline,
    'warning-outline': warningOutline,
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
