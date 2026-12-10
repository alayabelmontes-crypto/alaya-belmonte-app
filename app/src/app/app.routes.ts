import { Routes } from '@angular/router';
import { authGuard, guestGuard, pendingGuard, committeeToVerify, realRoleGuard, roleGuard } from './core/guards/guards';
import { COMMITTEE_ROLES } from './core/models/role';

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
    path: 'choose-mode',
    canActivate: [authGuard, realRoleGuard(['chairman', 'secretary'])],
    loadComponent: () => import('./pages/choose-mode/choose-mode.page').then((m) => m.ChooseModePage),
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
        path: 'dashboard',
        canActivate: [roleGuard(COMMITTEE_ROLES)],
        loadComponent: () => import('./features/dashboard/dashboard.page').then((m) => m.DashboardPage),
      },
      {
        path: 'account',
        loadComponent: () => import('./pages/account/account.page').then((m) => m.AccountPage),
      },
      {
        path: 'admin',
        canActivate: [roleGuard(['admin'])],
        loadComponent: () => import('./features/admin/admin-hub.page').then((m) => m.AdminHubPage),
      },
      {
        path: 'admin/settings',
        canActivate: [roleGuard(['admin'])],
        loadComponent: () => import('./features/admin/admin-settings.page').then((m) => m.AdminSettingsPage),
      },
      {
        path: 'admin/audit',
        canActivate: [roleGuard(['admin'])],
        loadComponent: () => import('./features/admin/admin-audit.page').then((m) => m.AdminAuditPage),
      },
      {
        path: 'admin/system',
        canActivate: [roleGuard(['admin'])],
        loadComponent: () => import('./features/admin/admin-system.page').then((m) => m.AdminSystemPage),
      },
      {
        path: 'admin/migration',
        canActivate: [roleGuard(['admin'])],
        loadComponent: () => import('./features/admin/migration.page').then((m) => m.MigrationPage),
      },
      {
        path: 'admin/users',
        canActivate: [roleGuard(['admin'])],
        loadComponent: () => import('./pages/admin-users/admin-users.page').then((m) => m.AdminUsersPage),
      },
      {
        path: 'admin/backup',
        canActivate: [roleGuard(['admin'])],
        loadComponent: () => import('./features/exports/backup.page').then((m) => m.BackupPage),
      },
      {
        path: 'apply/:type',
        canActivate: [roleGuard(['resident'])],
        loadComponent: () => import('./features/applications/pages/apply.page').then((m) => m.ApplyPage),
      },
      {
        path: 'my-applications',
        canActivate: [roleGuard(['resident'])],
        loadComponent: () =>
          import('./features/applications/pages/my-applications.page').then((m) => m.MyApplicationsPage),
      },
      {
        path: 'applications',
        canActivate: [roleGuard(COMMITTEE_ROLES)],
        loadComponent: () =>
          import('./features/applications/pages/committee-list.page').then((m) => m.CommitteeListPage),
      },
      {
        path: 'applications/:appNo',
        canActivate: [roleGuard(['resident', ...COMMITTEE_ROLES])],
        loadComponent: () =>
          import('./features/applications/pages/application-detail.page').then((m) => m.ApplicationDetailPage),
      },
      {
        path: 'applications/:appNo/receipt',
        canActivate: [roleGuard(['resident', ...COMMITTEE_ROLES])],
        loadComponent: () => import('./features/receipt/receipt.page').then((m) => m.ReceiptPage),
      },
      {
        path: 'my-dues',
        canActivate: [roleGuard(['resident'])],
        loadComponent: () => import('./features/dues/dues-flat.page').then((m) => m.DuesFlatPage),
      },
      {
        path: 'dues',
        canActivate: [roleGuard(COMMITTEE_ROLES)],
        loadComponent: () => import('./features/dues/dues.page').then((m) => m.DuesPage),
      },
      {
        path: 'dues/flat/:flatNo',
        canActivate: [roleGuard(COMMITTEE_ROLES)],
        loadComponent: () => import('./features/dues/dues-flat.page').then((m) => m.DuesFlatPage),
      },
      {
        path: 'dues/receipt/:paymentId',
        canActivate: [roleGuard(['resident', ...COMMITTEE_ROLES])],
        loadComponent: () => import('./features/dues/dues-receipt.page').then((m) => m.DuesReceiptPage),
      },
      {
        // Committee: verify the QR on a receipt, letter or permit.
        path: 'verify',
        canActivate: [roleGuard(['chairman', 'secretary', 'admin'])],
        loadComponent: () => import('./features/verify/verify.page').then((m) => m.VerifyPage),
      },
      {
        // A lift permit QR opens /scan: the chairman and secretary are sent to /verify.
        path: 'scan',
        canActivate: [committeeToVerify, roleGuard(['security', 'admin'])],
        loadComponent: () => import('./features/scan/scan.page').then((m) => m.ScanPage),
      },
      {
        path: 'stickers',
        canActivate: [roleGuard(['supervisor', 'admin'])],
        loadComponent: () => import('./features/stickers/stickers.page').then((m) => m.StickersPage),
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
