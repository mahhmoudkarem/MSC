import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, inject, input, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { Project, Worker, WorkerPayment } from '../../core/models/project.models';
import { ProjectsService } from '../../core/services/projects.service';
import { CompanySettingsService } from '../../core/services/company-settings.service';
import { DocumentActionsService } from '../../core/services/document-actions.service';
import { UiService, errorMessage } from '../../core/services/ui.service';
import { IconComponent } from '../../shared/components/icon.component';
import { EgpPipe } from '../../shared/pipes/format.pipes';
import { addDays, dayMonth, dayNameAr, formatDateAr, startOfWeek, todayIso, weekDates } from '../../shared/utilities/date.utils';
import { formatMoney, sanitizeDecimalInput, sumMoney, toNumber } from '../../shared/utilities/number.utils';

@Component({
  selector: 'app-project-detail',
  imports: [RouterLink, NgTemplateOutlet, IconComponent, EgpPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (notFound()) {
      <div class="card mx-auto max-w-lg text-center">
        <h1 class="text-xl font-bold text-navy">المشروع غير موجود</h1>
        <a routerLink="/projects" class="btn btn-primary mt-5">كل المشاريع</a>
      </div>
    } @else if (project(); as p) {
      <a routerLink="/projects" class="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-royal hover:underline">
        <app-icon name="arrow" [size]="16" class="rotate-180" /> كل المشاريع
      </a>

      <!-- Project header -->
      @if (editingProject()) {
        <form class="card mb-5" (submit)="$event.preventDefault(); saveProject()">
          <div class="grid gap-4 sm:grid-cols-2">
            <div>
              <label class="field-label" for="pname">اسم المشروع</label>
              <input id="pname" class="input" dir="auto" [value]="pName()" (input)="pName.set($any($event.target).value)" />
            </div>
            <div>
              <label class="field-label" for="ploc">المكان</label>
              <input id="ploc" class="input" dir="auto" [value]="pLocation()" (input)="pLocation.set($any($event.target).value)" />
            </div>
          </div>
          <div class="mt-4 flex flex-wrap gap-2">
            <button type="submit" class="btn btn-primary">حفظ</button>
            <button type="button" class="btn btn-ghost" (click)="editingProject.set(false)">إلغاء</button>
            <button type="button" class="btn btn-ghost ms-auto text-red-700" (click)="deleteProject(p)"><app-icon name="trash" [size]="18" /> حذف المشروع</button>
          </div>
        </form>
      } @else {
        <header class="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div class="min-w-0">
            <h1 class="page-title" dir="auto">{{ p.name }}</h1>
            <p class="mt-1 text-slate-600" dir="auto">{{ p.location || 'مشروع' }} · {{ workers().length }} عامل</p>
          </div>
          <button type="button" class="btn btn-ghost" (click)="startEditProject(p)"><app-icon name="edit" [size]="18" /> تعديل المشروع</button>
        </header>
      }

      <!-- Week navigation + export -->
      <section class="card mb-5 flex flex-wrap items-center gap-3">
        <div class="flex items-center gap-1">
          <button type="button" class="btn-icon" (click)="shiftWeek(-1)" aria-label="الأسبوع السابق" title="الأسبوع السابق"><app-icon name="arrow" class="rotate-180" /></button>
          <div class="min-w-0 px-1 text-center">
            <p class="text-xs text-slate-500">الأسبوع (السبت ← الجمعة)</p>
            <p class="font-bold text-navy">{{ weekLabel() }}</p>
          </div>
          <button type="button" class="btn-icon" (click)="shiftWeek(1)" aria-label="الأسبوع التالي" title="الأسبوع التالي"><app-icon name="arrow" /></button>
        </div>
        @if (!isCurrentWeek()) {
          <button type="button" class="btn btn-ghost text-sm" (click)="goToCurrentWeek()">هذا الأسبوع</button>
        }
        <div class="ms-auto text-end">
          <p class="text-xs text-slate-500">إجمالي الأسبوع</p>
          <p class="text-2xl font-bold text-navy tabular-nums" dir="ltr">{{ weekTotal() | egp }}</p>
        </div>
        <div class="flex w-full flex-wrap gap-2 sm:w-auto">
          <button type="button" class="btn btn-primary flex-1" [disabled]="actions.busy()" (click)="report('download')">
            <app-icon name="download" [size]="18" /> تصدير تقرير الأسبوع
          </button>
          <button type="button" class="btn btn-secondary" [disabled]="actions.busy()" (click)="report('preview')" aria-label="معاينة التقرير" title="معاينة التقرير">
            <app-icon name="eye" [size]="18" />
          </button>
        </div>
      </section>

      <div class="grid gap-5 lg:grid-cols-[20rem_minmax(0,1fr)]">
        <!-- Quick entry -->
        <div class="space-y-5 lg:sticky lg:top-6 lg:self-start">
          <form class="card" (submit)="$event.preventDefault(); addPayment()">
            <h2 class="card-title">{{ editingPaymentId() ? 'تعديل مبلغ' : 'تسجيل مبلغ لعامل' }}</h2>
            @if (!workers().length) {
              <p class="text-sm text-slate-500">أضف أول عامل في المشروع لتبدأ تسجيل المبالغ.</p>
              <button type="button" class="btn btn-primary mt-3 w-full" (click)="openWorkerForm()"><app-icon name="plus" [size]="18" /> إضافة عامل</button>
            } @else {
              <div class="grid gap-3">
                <div>
                  <label class="field-label" for="eworker">العامل</label>
                  <select id="eworker" class="input" [value]="entryWorkerId()" (change)="selectWorker($any($event.target).value)">
                    @for (w of workers(); track w.id) {
                      <option [value]="w.id">{{ w.name }}</option>
                    }
                  </select>
                </div>
                <div>
                  <label class="field-label" for="eamount">المبلغ (ج.م)</label>
                  <input id="eamount" class="input text-left text-lg font-bold" dir="ltr" inputmode="decimal" autocomplete="off" placeholder="0"
                    [value]="entryAmount()" (input)="onAmount($event)" />
                  <div class="mt-2 flex flex-wrap gap-1.5">
                    @for (q of quickAmounts(); track q) {
                      <button type="button" class="rounded-full border border-slate-200 px-3 py-1 text-sm font-semibold text-navy hover:border-royal hover:text-royal" (click)="entryAmount.set(q.toString())">{{ q }}</button>
                    }
                  </div>
                </div>
                <div>
                  <label class="field-label" for="edate">اليوم</label>
                  <select id="edate" class="input" [value]="entryDate()" (change)="entryDate.set($any($event.target).value)">
                    @for (d of dates(); track d) {
                      <option [value]="d">{{ dayLabel(d) }}{{ d === today ? ' (النهارده)' : '' }}</option>
                    }
                  </select>
                </div>
                <div>
                  <label class="field-label" for="enote">ملاحظة <span class="field-optional">(اختياري)</span></label>
                  <input id="enote" class="input" dir="auto" [value]="entryNote()" (input)="entryNote.set($any($event.target).value)" placeholder="مثال: سلفة، يومية، مواصلات" />
                </div>
                <button type="submit" class="btn btn-primary w-full" [disabled]="saving()">
                  <app-icon [name]="editingPaymentId() ? 'save' : 'plus'" [size]="18" /> {{ editingPaymentId() ? 'حفظ التعديل' : 'إضافة المبلغ' }}
                </button>
                @if (editingPaymentId()) {
                  <button type="button" class="btn btn-ghost w-full" (click)="cancelEdit()">إلغاء التعديل</button>
                }
              </div>
            }
          </form>

          <!-- Worker form -->
          @if (workerFormOpen()) {
            <form class="card" (submit)="$event.preventDefault(); saveWorker()">
              <h2 class="card-title">{{ editingWorker() ? 'تعديل بيانات العامل' : 'عامل جديد' }}</h2>
              <div class="grid gap-3">
                <div>
                  <label class="field-label" for="wname">الاسم <span class="text-red-600">*</span></label>
                  <input id="wname" class="input" dir="auto" [value]="wName()" (input)="wName.set($any($event.target).value)" />
                </div>
                <div>
                  <label class="field-label" for="wphone">الموبايل <span class="field-optional">(اختياري)</span></label>
                  <input id="wphone" class="input text-left" dir="ltr" inputmode="tel" [value]="wPhone()" (input)="wPhone.set($any($event.target).value)" />
                </div>
                <div>
                  <label class="field-label" for="wrate">اليومية المعتادة <span class="field-optional">(اختياري — تُكتب تلقائياً عند التسجيل)</span></label>
                  <input id="wrate" class="input text-left" dir="ltr" inputmode="decimal" [value]="wRate()" (input)="wRate.set(clean($event))" placeholder="مثال: 100" />
                </div>
                <div class="flex flex-wrap gap-2">
                  <button type="submit" class="btn btn-primary flex-1">حفظ العامل</button>
                  <button type="button" class="btn btn-ghost" (click)="workerFormOpen.set(false)">إلغاء</button>
                </div>
                @if (editingWorker(); as w) {
                  <button type="button" class="btn btn-ghost w-full text-red-700" (click)="deleteWorker(w)"><app-icon name="trash" [size]="18" /> حذف العامل</button>
                }
              </div>
            </form>
          } @else if (workers().length) {
            <button type="button" class="btn btn-secondary w-full" (click)="openWorkerForm()"><app-icon name="plus" [size]="18" /> إضافة عامل</button>
          }
        </div>

        <!-- Weekly sheet -->
        <section class="card min-w-0 p-0">
          <h2 class="card-title px-5 pt-5">حساب العمال هذا الأسبوع</h2>
          @if (!summaries().length) {
            <p class="px-5 pb-8 text-slate-500">لا يوجد عمال في هذا المشروع بعد.</p>
          } @else {
            <div class="hidden overflow-x-auto xl:block">
              <table class="w-full text-sm">
                <thead>
                  <tr class="bg-navy text-white">
                    <th class="px-3 py-2.5 text-start font-semibold">العامل</th>
                    @for (d of dates(); track d) {
                      <th class="px-1 py-2.5 text-center font-semibold" [class.bg-royal]="d === today">
                        {{ dayNameShort(d) }}<span class="block text-[11px] font-normal opacity-80">{{ dayMonthOf(d) }}</span>
                      </th>
                    }
                    <th class="px-3 py-2.5 text-end font-semibold">الإجمالي</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-100">
                  @for (s of summaries(); track s.worker.id) {
                    <tr class="cursor-pointer hover:bg-slate-50" (click)="toggle(s.worker.id)">
                      <td class="px-3 py-2.5 font-semibold text-navy" dir="auto">{{ s.worker.name }}</td>
                      @for (v of s.perDay; track $index) {
                        <td class="px-1 py-2.5 text-center tabular-nums" [class.text-slate-300]="!v">{{ v ? money(v) : '–' }}</td>
                      }
                      <td class="px-3 py-2.5 text-end font-bold text-navy tabular-nums" dir="ltr" style="text-align: left">{{ s.total | egp: false }}</td>
                    </tr>
                    @if (expanded().has(s.worker.id)) {
                      <tr><td [attr.colspan]="dates().length + 2" class="bg-mist/60 px-4 py-3">
                        <ng-container *ngTemplateOutlet="details; context: { $implicit: s }" />
                      </td></tr>
                    }
                  }
                </tbody>
                <tfoot>
                  <tr class="bg-mist font-bold text-navy">
                    <td class="px-3 py-2.5">إجمالي اليوم</td>
                    @for (v of dayTotals(); track $index) {
                      <td class="px-1 py-2.5 text-center tabular-nums">{{ v ? money(v) : '–' }}</td>
                    }
                    <td class="px-3 py-2.5 tabular-nums" dir="ltr" style="text-align: left">{{ weekTotal() | egp: false }}</td>
                  </tr>
                </tfoot>
              </table>
            </div>

            <ul class="divide-y divide-slate-100 xl:hidden">
              @for (s of summaries(); track s.worker.id) {
                <li>
                  <button type="button" class="flex w-full items-center gap-3 px-5 py-3 text-start" (click)="toggle(s.worker.id)" [attr.aria-expanded]="expanded().has(s.worker.id)">
                    <span class="min-w-0 flex-1">
                      <span class="block font-bold text-navy" dir="auto">{{ s.worker.name }}</span>
                      <span class="block text-xs text-slate-500">{{ s.payments.length }} مبلغ هذا الأسبوع</span>
                    </span>
                    <span class="font-bold text-navy tabular-nums" dir="ltr">{{ s.total | egp }}</span>
                  </button>
                  @if (expanded().has(s.worker.id)) {
                    <div class="bg-mist/60 px-5 py-3">
                      <ng-container *ngTemplateOutlet="details; context: { $implicit: s }" />
                    </div>
                  }
                </li>
              }
              <li class="flex items-center justify-between bg-mist px-5 py-3 font-bold text-navy">
                <span>إجمالي الأسبوع</span><span dir="ltr">{{ weekTotal() | egp }}</span>
              </li>
            </ul>
          }
        </section>
      </div>

      <ng-template #details let-s>
        @if (!s.payments.length) {
          <p class="text-sm text-slate-500">لا توجد مبالغ مسجلة لهذا العامل في هذا الأسبوع.</p>
        } @else {
          <ul class="divide-y divide-slate-200/70">
            @for (pay of s.payments; track pay.id) {
              <li class="flex flex-wrap items-center gap-2 py-2 text-sm">
                <span class="w-28 shrink-0 text-slate-600">{{ dayLabel(pay.date) }}</span>
                <span class="min-w-0 flex-1 text-slate-500" dir="auto">{{ pay.note }}</span>
                <span class="font-bold text-navy tabular-nums" dir="ltr">{{ pay.amount | egp }}</span>
                <button type="button" class="btn-icon h-8 w-8" (click)="editPayment(pay)" [attr.aria-label]="'تعديل مبلغ ' + pay.amount" title="تعديل"><app-icon name="edit" [size]="16" /></button>
                <button type="button" class="btn-icon h-8 w-8 hover:text-red-700" (click)="deletePayment(pay, s.worker)" [attr.aria-label]="'حذف مبلغ ' + pay.amount" title="حذف"><app-icon name="trash" [size]="16" /></button>
              </li>
            }
          </ul>
        }
        <div class="mt-2 flex flex-wrap gap-2">
          <button type="button" class="btn btn-secondary min-h-9 text-sm" (click)="quickFor(s.worker)"><app-icon name="plus" [size]="16" /> مبلغ لـ {{ s.worker.name }}</button>
          <button type="button" class="btn btn-ghost min-h-9 text-sm" (click)="openWorkerForm(s.worker)"><app-icon name="edit" [size]="16" /> بيانات العامل</button>
        </div>
      </ng-template>
    } @else {
      <div class="card animate-pulse text-slate-400">جاري التحميل…</div>
    }
  `,
})
export class ProjectDetailComponent {
  private readonly projectsService = inject(ProjectsService);
  private readonly settings = inject(CompanySettingsService);
  protected readonly actions = inject(DocumentActionsService);
  private readonly ui = inject(UiService);
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** Route parameter. */
  readonly id = input.required<string>();

  protected readonly today = todayIso();
  protected readonly project = signal<Project | null>(null);
  protected readonly notFound = signal(false);
  protected readonly workers = signal<Worker[]>([]);
  protected readonly payments = signal<WorkerPayment[]>([]);
  protected readonly weekStart = signal(startOfWeek(this.today));
  protected readonly dates = computed(() => weekDates(this.weekStart()));
  protected readonly expanded = signal(new Set<string>());
  protected readonly saving = signal(false);

  // quick entry
  protected readonly entryWorkerId = signal('');
  protected readonly entryAmount = signal('');
  protected readonly entryDate = signal(this.today);
  protected readonly entryNote = signal('');
  protected readonly editingPaymentId = signal<string | null>(null);

  // project edit
  protected readonly editingProject = signal(false);
  protected readonly pName = signal('');
  protected readonly pLocation = signal('');

  // worker form
  protected readonly workerFormOpen = signal(false);
  protected readonly editingWorker = signal<Worker | null>(null);
  protected readonly wName = signal('');
  protected readonly wPhone = signal('');
  protected readonly wRate = signal('');

  protected readonly summaries = computed(() =>
    this.projectsService.summarize(this.workers(), this.payments(), this.dates()),
  );
  protected readonly weekTotal = computed(() => sumMoney(this.summaries().map((s) => s.total)));
  protected readonly dayTotals = computed(() =>
    this.dates().map((_, i) => sumMoney(this.summaries().map((s) => s.perDay[i]))),
  );
  protected readonly isCurrentWeek = computed(() => this.weekStart() === startOfWeek(this.today));
  protected readonly weekLabel = computed(() => `${formatDateAr(this.dates()[0])} – ${formatDateAr(this.dates()[6])}`);
  protected readonly quickAmounts = computed(() => {
    const rate = this.workers().find((w) => w.id === this.entryWorkerId())?.dailyRate ?? 0;
    return [...new Set([rate, 50, 100, 200, 500].filter((v) => v > 0))];
  });

  constructor() {
    effect(() => {
      this.projectsService.revision();
      const id = this.id();
      const from = this.dates()[0];
      const to = this.dates()[6];
      void this.load(id, from, to);
    });
  }

  private async load(id: string, from: string, to: string): Promise<void> {
    try {
      const [project, workers, payments] = await Promise.all([
        this.projectsService.getProject(id),
        this.projectsService.listWorkers(id),
        this.projectsService.listPayments(id, from, to),
      ]);
      if (!project) {
        this.notFound.set(true);
        return;
      }
      this.project.set(project);
      this.workers.set(workers);
      this.payments.set(payments);
      if (!workers.some((w) => w.id === this.entryWorkerId()) && workers.length) this.selectWorker(workers[0].id);
    } catch (err) {
      this.ui.error(errorMessage(err, 'تعذر تحميل بيانات المشروع.'));
    }
  }

  // ---------- helpers for the template ----------
  protected dayLabel(iso: string): string {
    return `${dayNameAr(iso)} ${dayMonth(iso)}`;
  }
  protected dayNameShort(iso: string): string {
    return dayNameAr(iso);
  }
  protected dayMonthOf(iso: string): string {
    return dayMonth(iso);
  }
  protected money(v: number): string {
    return Number.isInteger(v) ? v.toLocaleString('en-US') : formatMoney(v);
  }
  protected clean(event: Event): string {
    const el = event.target as HTMLInputElement;
    const v = sanitizeDecimalInput(el.value);
    if (v !== el.value) el.value = v;
    return v;
  }

  // ---------- week ----------
  protected shiftWeek(delta: number): void {
    this.weekStart.set(addDays(this.weekStart(), delta * 7));
    this.resetEntryDate();
  }
  protected goToCurrentWeek(): void {
    this.weekStart.set(startOfWeek(this.today));
    this.resetEntryDate();
  }
  private resetEntryDate(): void {
    const dates = this.dates();
    this.entryDate.set(dates.includes(this.today) ? this.today : dates[0]);
  }

  // ---------- payments ----------
  protected selectWorker(id: string): void {
    this.entryWorkerId.set(id);
    const rate = this.workers().find((w) => w.id === id)?.dailyRate ?? 0;
    if (!this.editingPaymentId()) this.entryAmount.set(rate ? String(rate) : '');
  }

  protected onAmount(event: Event): void {
    this.entryAmount.set(this.clean(event));
  }

  protected quickFor(worker: Worker): void {
    this.cancelEdit();
    this.selectWorker(worker.id);
    this.focus('#eamount');
  }

  protected async addPayment(): Promise<void> {
    const worker = this.workers().find((w) => w.id === this.entryWorkerId());
    const amount = toNumber(this.entryAmount());
    if (!worker) return this.ui.error('اختر العامل.');
    if (!(amount > 0)) {
      this.focus('#eamount');
      return this.ui.error('اكتب المبلغ.');
    }
    this.saving.set(true);
    try {
      const editing = this.editingPaymentId();
      await this.projectsService.savePayment({
        id: editing ?? undefined,
        projectId: this.id(),
        workerId: worker.id,
        date: this.entryDate(),
        amount,
        note: this.entryNote(),
      });
      this.ui.success(`${editing ? 'تم تعديل' : 'تم تسجيل'} ${formatMoney(amount)} ج.م لـ ${worker.name} (${this.dayLabel(this.entryDate())})`);
      this.editingPaymentId.set(null);
      this.entryNote.set('');
      this.entryAmount.set(worker.dailyRate ? String(worker.dailyRate) : '');
      this.expanded.update((s) => new Set(s).add(worker.id));
    } catch (err) {
      this.ui.error(errorMessage(err, 'تعذر حفظ المبلغ.'));
    } finally {
      this.saving.set(false);
    }
  }

  protected editPayment(p: WorkerPayment): void {
    this.editingPaymentId.set(p.id);
    this.entryWorkerId.set(p.workerId);
    this.entryAmount.set(String(p.amount));
    this.entryDate.set(p.date);
    this.entryNote.set(p.note);
    this.focus('#eamount');
  }

  protected cancelEdit(): void {
    if (!this.editingPaymentId()) return;
    this.editingPaymentId.set(null);
    this.entryNote.set('');
    this.selectWorker(this.entryWorkerId());
    this.resetEntryDate();
  }

  protected async deletePayment(p: WorkerPayment, w: Worker): Promise<void> {
    const ok = await this.ui.confirm({
      title: 'حذف المبلغ؟',
      message: `سيتم حذف ${formatMoney(p.amount)} ج.م من حساب ${w.name} (${this.dayLabel(p.date)}).`,
      confirmText: 'حذف',
      danger: true,
    });
    if (!ok) return;
    await this.projectsService.deletePayment(p.id);
    if (this.editingPaymentId() === p.id) this.cancelEdit();
    this.ui.success('تم حذف المبلغ');
  }

  protected toggle(workerId: string): void {
    this.expanded.update((s) => {
      const next = new Set(s);
      if (next.has(workerId)) next.delete(workerId);
      else next.add(workerId);
      return next;
    });
  }

  // ---------- workers ----------
  protected openWorkerForm(worker?: Worker): void {
    this.editingWorker.set(worker ?? null);
    this.wName.set(worker?.name ?? '');
    this.wPhone.set(worker?.phone ?? '');
    this.wRate.set(worker?.dailyRate ? String(worker.dailyRate) : '');
    this.workerFormOpen.set(true);
    this.focus('#wname');
  }

  protected async saveWorker(): Promise<void> {
    try {
      const w = await this.projectsService.saveWorker({
        id: this.editingWorker()?.id,
        projectId: this.id(),
        name: this.wName(),
        phone: this.wPhone(),
        dailyRate: toNumber(this.wRate()),
      });
      this.ui.success(`تم حفظ ${w.name}`);
      // Update the local list right away so the daily rate is known before the reload finishes.
      this.workers.update((list) => (list.some((x) => x.id === w.id) ? list.map((x) => (x.id === w.id ? w : x)) : [...list, w]));
      this.workerFormOpen.set(false);
      if (!this.editingWorker()) {
        this.selectWorker(w.id);
        this.focus('#eamount');
      }
      this.editingWorker.set(null);
    } catch (err) {
      this.ui.error(errorMessage(err, 'تعذر حفظ العامل.'));
    }
  }

  protected async deleteWorker(w: Worker): Promise<void> {
    const ok = await this.ui.confirm({
      title: `حذف ${w.name}؟`,
      message: 'سيتم حذف العامل وكل المبالغ المسجلة له في هذا المشروع (في كل الأسابيع). لا يمكن التراجع.',
      confirmText: 'حذف العامل',
      danger: true,
    });
    if (!ok) return;
    await this.projectsService.deleteWorker(w);
    this.workerFormOpen.set(false);
    this.editingWorker.set(null);
    this.ui.success(`تم حذف ${w.name}`);
  }

  // ---------- project ----------
  protected startEditProject(p: Project): void {
    this.pName.set(p.name);
    this.pLocation.set(p.location);
    this.editingProject.set(true);
  }

  protected async saveProject(): Promise<void> {
    try {
      const p = await this.projectsService.saveProject({ id: this.id(), name: this.pName(), location: this.pLocation() });
      this.project.set(p);
      this.editingProject.set(false);
      this.ui.success('تم حفظ بيانات المشروع');
    } catch (err) {
      this.ui.error(errorMessage(err, 'تعذر حفظ المشروع.'));
    }
  }

  protected async deleteProject(p: Project): Promise<void> {
    const ok = await this.ui.confirm({
      title: `حذف مشروع ${p.name}؟`,
      message: 'سيتم حذف المشروع وكل العمال وكل المبالغ المسجلة فيه نهائياً. يُفضّل عمل نسخة احتياطية أولاً.',
      confirmText: 'حذف المشروع نهائياً',
      danger: true,
    });
    if (!ok) return;
    await this.projectsService.deleteProject(p.id);
    this.ui.success(`تم حذف مشروع ${p.name}`);
    void this.router.navigate(['/projects']);
  }

  // ---------- report ----------
  protected async report(mode: 'preview' | 'download'): Promise<void> {
    const project = this.project();
    if (!project) return;
    if (!this.workers().length) return this.ui.error('لا يوجد عمال في هذا المشروع.');
    await this.actions.workerReport(
      { project, company: this.settings.snapshot(), dates: this.dates(), summaries: this.summaries() },
      mode,
    );
  }

  private focus(selector: string): void {
    setTimeout(() => {
      const el = this.host.nativeElement.querySelector<HTMLInputElement>(selector);
      el?.focus();
      el?.select?.();
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }
}
