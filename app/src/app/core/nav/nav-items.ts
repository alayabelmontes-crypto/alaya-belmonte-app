import { COMMITTEE_ROLES, Role, ROLES } from '../models/role';

export interface NavItem {
  /** Stable id, also used as the tab id. */
  id: string;
  /** i18n key for the label. */
  labelKey: string;
  /** Ionicon name (registered in app.config.ts). */
  icon: string;
  /** Absolute router path. */
  path: string;
  /** Roles that see this item. The API enforces the real permission. */
  roles: readonly Role[];
}

/**
 * Navigation for every role, in display order. Later build phases add items
 * here together with their routes.
 */
export const NAV_ITEMS: readonly NavItem[] = [
  { id: 'home', labelKey: 'nav.home', icon: 'home-outline', path: '/home', roles: ROLES },
  { id: 'dashboard', labelKey: 'nav.dashboard', icon: 'stats-chart-outline', path: '/dashboard', roles: COMMITTEE_ROLES },
  { id: 'my-applications', labelKey: 'nav.myApplications', icon: 'document-text-outline', path: '/my-applications', roles: ['resident'] },
  { id: 'my-dues', labelKey: 'nav.myDues', icon: 'wallet-outline', path: '/my-dues', roles: ['resident'] },
  { id: 'applications', labelKey: 'nav.applications', icon: 'file-tray-full-outline', path: '/applications', roles: COMMITTEE_ROLES },
  { id: 'dues', labelKey: 'nav.dues', icon: 'wallet-outline', path: '/dues', roles: COMMITTEE_ROLES },
  { id: 'stickers', labelKey: 'nav.stickers', icon: 'car-outline', path: '/stickers', roles: ['supervisor', 'admin'] },
  { id: 'scan', labelKey: 'nav.scan', icon: 'qr-code-outline', path: '/scan', roles: ['security', 'admin'] },
  { id: 'admin-users', labelKey: 'nav.adminUsers', icon: 'people-outline', path: '/admin/users', roles: ['admin'] },
  { id: 'backup', labelKey: 'nav.backup', icon: 'archive-outline', path: '/admin/backup', roles: ['admin'] },
  { id: 'account', labelKey: 'nav.account', icon: 'person-circle-outline', path: '/account', roles: ROLES },
];

/** Maximum number of buttons in the bottom tab bar (including "More"). */
export const MAX_TABS = 5;

export function navForRole(role: Role | null | undefined, items: readonly NavItem[] = NAV_ITEMS): NavItem[] {
  if (!role) {
    return [];
  }
  return items.filter((item) => item.roles.includes(role));
}

export interface TabSplit {
  tabs: NavItem[];
  overflow: NavItem[];
}

/**
 * Splits navigation for the phone/tablet tab bar. If everything fits it is
 * shown as tabs; otherwise the first (MAX_TABS - 1) are tabs and the rest go
 * to the "More" page.
 */
export function splitForTabs(items: readonly NavItem[], max: number = MAX_TABS): TabSplit {
  if (items.length <= max) {
    return { tabs: [...items], overflow: [] };
  }
  return { tabs: items.slice(0, max - 1), overflow: items.slice(max - 1) };
}
