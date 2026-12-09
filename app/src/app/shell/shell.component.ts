import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import {
  IonContent,
  IonHeader,
  IonIcon,
  IonItem,
  IonLabel,
  IonList,
  IonMenu,
  IonRouterOutlet,
  IonSplitPane,
  IonTabBar,
  IonTabButton,
  IonTitle,
  IonToolbar,
} from '@ionic/angular/standalone';
import { filter, map } from 'rxjs';

import { DESKTOP_MEDIA_QUERY, LayoutService } from '../core/layout/layout.service';
import { navForRole, splitForTabs } from '../core/nav/nav-items';
import { SessionStore } from '../core/session/session.store';
import { TranslatePipe } from '../core/i18n/translate.pipe';

/**
 * Responsive shell.
 * - Laptop/desktop (wide screen + mouse): split pane with a left sidebar.
 * - Phones and all tablets: bottom tab bar; extra items go to "More".
 */
@Component({
  selector: 'app-shell',
  imports: [
    RouterLink,
    RouterLinkActive,
    IonSplitPane,
    IonMenu,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonContent,
    IonList,
    IonItem,
    IonIcon,
    IonLabel,
    IonRouterOutlet,
    IonTabBar,
    IonTabButton,
    TranslatePipe,
  ],
  templateUrl: './shell.component.html',
  styleUrl: './shell.component.scss',
})
export class ShellComponent {
  private readonly layout = inject(LayoutService);
  private readonly session = inject(SessionStore);
  private readonly router = inject(Router);

  readonly desktopQuery = DESKTOP_MEDIA_QUERY;
  readonly isDesktop = this.layout.isDesktop;
  readonly user = this.session.user;

  readonly items = computed(() => navForRole(this.session.role()));
  readonly split = computed(() => splitForTabs(this.items()));

  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );

  /** Id of the tab that matches the current URL ("more" for overflow pages). */
  readonly selectedTab = computed(() => {
    const url = this.url();
    const match = (path: string) => url === path || url.startsWith(path + '/') || url.startsWith(path + '?');
    const tab = this.split().tabs.find((item) => match(item.path));
    if (tab) {
      return tab.id;
    }
    if (match('/more') || this.split().overflow.some((item) => match(item.path))) {
      return 'more';
    }
    return '';
  });
}
