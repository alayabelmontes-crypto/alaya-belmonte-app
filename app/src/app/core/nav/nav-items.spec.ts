import { ROLES, Role } from '../models/role';
import { MAX_TABS, NAV_ITEMS, NavItem, navForRole, splitForTabs } from './nav-items';

const item = (id: string, roles: readonly Role[] = ROLES): NavItem => ({ id, labelKey: id, icon: 'home-outline', path: '/' + id, roles });

describe('nav-items', () => {
  it('returns nothing when there is no role', () => {
    expect(navForRole(null)).toEqual([]);
    expect(navForRole(undefined)).toEqual([]);
  });

  it('filters items by role', () => {
    const items = [item('a', ['admin']), item('b', ['resident', 'admin']), item('c')];
    expect(navForRole('resident', items).map((i) => i.id)).toEqual(['b', 'c']);
    expect(navForRole('admin', items).map((i) => i.id)).toEqual(['a', 'b', 'c']);
    expect(navForRole('security', items).map((i) => i.id)).toEqual(['c']);
  });

  it('gives every role at least home and account', () => {
    for (const role of ROLES) {
      const ids = navForRole(role, NAV_ITEMS).map((i) => i.id);
      expect(ids).toContain('home');
      expect(ids).toContain('account');
    }
  });

  it('shows applications screens to the right roles', () => {
    expect(navForRole('resident', NAV_ITEMS).map((i) => i.id)).toEqual(['home', 'my-applications', 'my-dues', 'account']);
    expect(navForRole('chairman', NAV_ITEMS).map((i) => i.id)).toEqual(['home', 'dashboard', 'applications', 'dues', 'account']);
    expect(navForRole('admin', NAV_ITEMS).map((i) => i.id)).toEqual(['home', 'dashboard', 'applications', 'dues', 'stickers', 'scan', 'admin-users', 'backup', 'account']);
    expect(navForRole('supervisor', NAV_ITEMS).map((i) => i.id)).toEqual(['home', 'stickers', 'account']);
    expect(navForRole('security', NAV_ITEMS).map((i) => i.id)).toEqual(['home', 'scan', 'account']);
  });

  it('keeps all items as tabs when they fit', () => {
    const items = [1, 2, 3, 4, 5].map((n) => item('i' + n));
    const split = splitForTabs(items);
    expect(split.tabs.length).toBe(5);
    expect(split.overflow.length).toBe(0);
  });

  it('moves extra items to "More" when they do not fit', () => {
    const items = [1, 2, 3, 4, 5, 6, 7].map((n) => item('i' + n));
    const split = splitForTabs(items);
    expect(split.tabs.map((i) => i.id)).toEqual(['i1', 'i2', 'i3', 'i4']);
    expect(split.overflow.map((i) => i.id)).toEqual(['i5', 'i6', 'i7']);
    expect(split.tabs.length + 1).toBe(MAX_TABS);
  });
});
