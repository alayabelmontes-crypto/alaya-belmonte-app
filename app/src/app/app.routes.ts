import { Routes } from '@angular/router';
import { authGuard, guestGuard, pendingGuard, roleGuard } from './core/guards/guards';

export const routes: Routes = [
  {
    path: 'login',
    canActivate: [guestGuard],
    loadComponent: () => import('./pages/login/login.page').then((m) => m.LoginPage),
  },
  {
    path: 'pending',
    canActivate: [pendingGuard],
    loadComponent: () => import('./pages/pending/pending.page').then((m) => m.PendingPage),
  },
  {
    path: '',
    canActivate: [authGuard],
    loadComponent: () => import('./shell/shell.component').then((m) => m.ShellComponent),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'home' },
      {
        path: 'home',
        loadComponent: () => import('./pages/home/home.page').then((m) => m.HomePage),
      },
      {
        path: 'account',
        loadComponent: () => import('./pages/account/account.page').then((m) => m.AccountPage),
      },
      {
        path: 'admin/users',
        canActivate: [roleGuard(['admin'])],
        loadComponent: () => import('./pages/admin-users/admin-users.page').then((m) => m.AdminUsersPage),
      },
      {
        path: 'more',
        loadComponent: () => import('./pages/more/more.page').then((m) => m.MorePage),
      },
    ],
  },
  {
    path: '**',
    loadComponent: () => import('./pages/not-found/not-found.page').then((m) => m.NotFoundPage),
  },
];
