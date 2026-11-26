import { Routes } from '@angular/router';
import { unsavedChangesGuard } from '../../core/guards/unsaved-changes.guard';

/** MEASUREMENT: create (/new) and edit (/:id) share the reusable document editor. */
export const MEASUREMENT_ROUTES: Routes = [
  {
    path: 'new',
    title: 'مستخلص جديد | MSC',
    data: { type: 'measurement' },
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () => import('../../shared/components/document-editor.component').then((m) => m.DocumentEditorComponent),
  },
  {
    path: ':id',
    title: 'تعديل مستخلص | MSC',
    data: { type: 'measurement' },
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () => import('../../shared/components/document-editor.component').then((m) => m.DocumentEditorComponent),
  },
];
