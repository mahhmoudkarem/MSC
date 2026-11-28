import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ProjectOverview, ProjectsService } from '../../core/services/projects.service';
import { UiService, errorMessage } from '../../core/services/ui.service';
import { IconComponent } from '../../shared/components/icon.component';
import { EgpPipe } from '../../shared/pipes/format.pipes';
import { addDays, formatDateAr, startOfWeek, todayIso } from '../../shared/utilities/date.utils';

@Component({
  selector: 'app-projects-list',
  imports: [RouterLink, IconComponent, EgpPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 class="page-title">المشاريع والعمال</h1>
        <p class="mt-1 text-slate-600">سجّل الفلوس اللي بياخدها كل عامل في كل مشروع، واطبع تقرير الأسبوع وقت القبض.</p>
      </div>
      <button type="button" class="btn btn-primary" (click)="showForm.set(!showForm())">
        <app-icon name="plus" [size]="18" /> مشروع جديد
      </button>
    </header>

    @if (showForm()) {
      <form class="card mb-6" (submit)="$event.preventDefault(); create()">
        <h2 class="card-title">مشروع جديد</h2>
        <div class="grid gap-4 sm:grid-cols-2">
          <div>
            <label class="field-label" for="pname">اسم المشروع <span class="text-red-600">*</span></label>
            <input id="pname" class="input" dir="auto" [value]="name()" (input)="name.set($any($event.target).value)" placeholder="مثال: فيلا التجمع الخامس" />
          </div>
          <div>
            <label class="field-label" for="ploc">المكان <span class="field-optional">(اختياري)</span></label>
            <input id="ploc" class="input" dir="auto" [value]="location()" (input)="location.set($any($event.target).value)" />
          </div>
        </div>
        <div class="mt-4 flex gap-2">
          <button type="submit" class="btn btn-primary" [disabled]="saving()">حفظ المشروع</button>
          <button type="button" class="btn btn-ghost" (click)="showForm.set(false)">إلغاء</button>
        </div>
      </form>
    }

    <p class="mb-3 text-sm font-semibold text-slate-500">الأسبوع الحالي: {{ weekLabel() }}</p>

    @if (loading()) {
      <div class="card text-center text-slate-400">جاري التحميل…</div>
    } @else if (!projects().length) {
      <div class="card py-12 text-center">
        <p class="text-slate-500">لا توجد مشاريع بعد. أضف أول مشروع ثم سجّل العمال والمبالغ.</p>
        <button type="button" class="btn btn-primary mt-4" (click)="showForm.set(true)"><app-icon name="plus" [size]="18" /> مشروع جديد</button>
      </div>
    } @else {
      <div class="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        @for (o of projects(); track o.project.id) {
          <a [routerLink]="['/projects', o.project.id]" class="group flex flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-royal hover:shadow-md">
            <span class="text-lg font-bold text-navy" dir="auto">{{ o.project.name }}</span>
            <span class="text-sm text-slate-500" dir="auto">{{ o.project.location || '—' }}</span>
            <span class="mt-4 flex items-end justify-between gap-3 border-t border-slate-100 pt-3">
              <span class="text-sm text-slate-500">{{ o.workerCount }} عامل</span>
              <span class="text-end">
                <span class="block text-xs text-slate-500">مدفوع هذا الأسبوع</span>
                <span class="block text-lg font-bold text-navy tabular-nums" dir="ltr">{{ o.periodTotal | egp }}</span>
              </span>
            </span>
          </a>
        }
      </div>
    }
  `,
})
export class ProjectsListComponent {
  private readonly projectsService = inject(ProjectsService);
  private readonly ui = inject(UiService);
  private readonly router = inject(Router);

  protected readonly projects = signal<ProjectOverview[]>([]);
  protected readonly loading = signal(true);
  protected readonly showForm = signal(false);
  protected readonly saving = signal(false);
  protected readonly name = signal('');
  protected readonly location = signal('');

  private readonly weekStart = startOfWeek(todayIso());
  protected readonly weekLabel = computed(() => `${formatDateAr(this.weekStart)} – ${formatDateAr(addDays(this.weekStart, 6))}`);

  constructor() {
    effect(() => {
      this.projectsService.revision();
      void this.load();
    });
  }

  private async load(): Promise<void> {
    try {
      this.projects.set(await this.projectsService.overview(this.weekStart, addDays(this.weekStart, 6)));
    } catch (err) {
      this.ui.error(errorMessage(err, 'تعذر تحميل المشاريع.'));
    } finally {
      this.loading.set(false);
    }
  }

  protected async create(): Promise<void> {
    if (!this.name().trim()) {
      this.ui.error('اكتب اسم المشروع.');
      return;
    }
    this.saving.set(true);
    try {
      const p = await this.projectsService.saveProject({ name: this.name(), location: this.location() });
      this.ui.success(`تم إنشاء مشروع ${p.name}`);
      void this.router.navigate(['/projects', p.id]);
    } catch (err) {
      this.ui.error(errorMessage(err, 'تعذر حفظ المشروع.'));
    } finally {
      this.saving.set(false);
    }
  }
}
