import { Routes } from '@angular/router';

/** Projects & workers: weekly payment sheets per project. */
export const PROJECT_ROUTES: Routes = [
  {
    path: '',
    title: 'المشاريع والعمال | MSC',
    loadComponent: () => import('./projects-list.component').then((m) => m.ProjectsListComponent),
  },
  {
    path: ':id',
    title: 'حساب العمال | MSC',
    loadComponent: () => import('./project-detail.component').then((m) => m.ProjectDetailComponent),
  },
];
