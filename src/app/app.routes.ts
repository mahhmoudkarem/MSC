import { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    title: 'الرئيسية | MSC',
    loadComponent: () => import('./features/dashboard/dashboard.component').then((m) => m.DashboardComponent),
  },
  {
    path: 'quotations',
    loadChildren: () => import('./features/quotations/quotations.routes').then((m) => m.QUOTATION_ROUTES),
  },
  {
    path: 'invoices',
    loadChildren: () => import('./features/invoices/invoices.routes').then((m) => m.INVOICE_ROUTES),
  },
  {
    path: 'measurements',
    loadChildren: () =>
      import('./features/measurement-statements/measurement-statements.routes').then((m) => m.MEASUREMENT_ROUTES),
  },
  {
    path: 'projects',
    loadChildren: () => import('./features/projects/projects.routes').then((m) => m.PROJECT_ROUTES),
  },
  {
    path: 'history',
    title: 'سجل المستندات | MSC',
    loadComponent: () =>
      import('./features/document-history/document-history.component').then((m) => m.DocumentHistoryComponent),
  },
  {
    path: 'settings',
    title: 'إعدادات الشركة | MSC',
    loadComponent: () =>
      import('./features/company-settings/company-settings.component').then((m) => m.CompanySettingsComponent),
  },
  { path: '**', redirectTo: '' },
];
