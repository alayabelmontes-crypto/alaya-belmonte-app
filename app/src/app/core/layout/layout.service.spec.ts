import { TestBed } from '@angular/core/testing';
import { DESKTOP_MEDIA_QUERY, LayoutService } from './layout.service';

describe('LayoutService', () => {
  it('uses the desktop query (wide screen AND fine pointer)', () => {
    expect(DESKTOP_MEDIA_QUERY).toBe('(min-width: 1200px) and (pointer: fine)');
  });

  it('follows matchMedia changes', () => {
    let listener: ((e: MediaQueryListEvent) => void) | undefined;
    const fakeQuery = {
      matches: false,
      addEventListener: (_: string, l: (e: MediaQueryListEvent) => void) => (listener = l),
      removeEventListener: () => undefined,
    } as unknown as MediaQueryList;
    spyOn(window, 'matchMedia').and.returnValue(fakeQuery);

    const layout = TestBed.inject(LayoutService);
    expect(window.matchMedia).toHaveBeenCalledWith(DESKTOP_MEDIA_QUERY);
    expect(layout.isDesktop()).toBeFalse();

    listener!({ matches: true } as MediaQueryListEvent);
    expect(layout.isDesktop()).toBeTrue();
  });
});
