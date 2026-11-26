import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnInit,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormArray, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AppDocument, DocumentType, MeasuredItem, PricedItem } from '../../core/models/document.models';
import { DOCUMENT_TYPES, isDocumentType } from '../../core/models/document-types';
import { CompanySettingsService } from '../../core/services/company-settings.service';
import { DocumentNumberingService } from '../../core/services/document-numbering.service';
import { DocumentService, DuplicateNumberError } from '../../core/services/document.service';
import { DocumentActionsService } from '../../core/services/document-actions.service';
import { UiService, errorMessage } from '../../core/services/ui.service';
import { createId } from '../utilities/id.utils';
import { isValidIsoDate, todayIso } from '../utilities/date.utils';
import { lineTotal, sumMoney, toNumber } from '../utilities/number.utils';
import { ItemGroup, ItemValue, createItemGroup, isBlankItem, itemTotal } from '../utilities/item-form';
import { ItemsTableComponent } from './items-table.component';
import { CopyActionsComponent } from './copy-actions.component';
import { IconComponent } from './icon.component';
import { ArDatePipe, EgpPipe } from '../pipes/format.pipes';

export interface CanLeave {
  canLeave(): Promise<boolean>;
}

/**
 * One editor for the three document types. The type comes from route data,
 * the optional `id` from the route parameter (component input binding).
 */
@Component({
  selector: 'app-document-editor',
  imports: [ReactiveFormsModule, RouterLink, ItemsTableComponent, CopyActionsComponent, IconComponent, EgpPipe, ArDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(window:beforeunload)': 'onBeforeUnload($event)' },
  template: `
    @if (notFound()) {
      <div class="card mx-auto max-w-lg text-center">
        <h1 class="text-xl font-bold text-navy">المستند غير موجود</h1>
        <p class="mt-2 text-slate-600">ربما تم حذفه. يمكنك الرجوع إلى سجل المستندات.</p>
        <a routerLink="/history" class="btn btn-primary mt-5">سجل المستندات</a>
      </div>
    } @else if (loading()) {
      <div class="card animate-pulse text-slate-400">جاري التحميل…</div>
    } @else {
      <form [formGroup]="form" (ngSubmit)="saveAndDownload()" class="pb-28 lg:pb-0" novalidate>
        <header class="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p class="text-sm font-semibold text-royal">{{ meta().pluralAr }}</p>
            <h1 class="page-title">
              {{ docId() ? 'تعديل ' + meta().labelAr : meta().newLabelAr }}
              @if (docId()) {
                <span class="ms-2 align-middle text-base font-semibold text-slate-400" dir="ltr">{{ form.controls.number.value }}</span>
              }
            </h1>
          </div>
          @if (docId()) {
            <button type="button" class="btn btn-ghost" (click)="startNew()">
              <app-icon name="plus" [size]="18" /> {{ meta().newLabelAr }}
            </button>
          }
        </header>

        @if (copiedFrom(); as src) {
          <div class="mb-5 flex items-start gap-3 rounded-xl border border-royal/25 bg-royal/5 px-4 py-3 text-sm leading-6 text-navy">
            <app-icon name="check" [size]="18" class="mt-0.5 text-royal" />
            <span>
              تم نسخ البيانات من <b dir="ltr">{{ src }}</b>. عدّل ما تريد ثم احفظ لإنشاء {{ meta().labelAr }} جديد برقم
              <b dir="ltr">{{ form.controls.number.value }}</b> — المستند الأصلي لن يتغير.
            </span>
          </div>
        }

        <div class="grid gap-6 lg:grid-cols-[minmax(0,1fr)_19rem]">
          <div class="min-w-0 space-y-5">
            <section class="card">
              <h2 class="card-title">بيانات المستند</h2>
              <div class="grid gap-4 sm:grid-cols-2">
                <div>
                  <label class="field-label" for="number">رقم {{ meta().labelAr }} <span class="text-red-600">*</span></label>
                  <input id="number" class="input text-left font-semibold" dir="ltr" formControlName="number" [class.input-error]="invalid('number') || numberError()" />
                  @if (numberError()) {
                    <p class="field-error">{{ numberError() }}</p>
                  } @else if (invalid('number')) {
                    <p class="field-error">رقم المستند مطلوب</p>
                  } @else {
                    <p class="field-hint">يُنشأ تلقائياً ويمكنك تعديله.</p>
                  }
                </div>
                <div>
                  <label class="field-label" for="date">التاريخ <span class="text-red-600">*</span></label>
                  <input id="date" type="date" class="input" formControlName="date" [class.input-error]="invalid('date')" />
                  @if (invalid('date')) {
                    <p class="field-error">اختر تاريخاً صحيحاً</p>
                  }
                </div>
              </div>
            </section>

            <section class="card">
              <h2 class="card-title">العميل والمشروع</h2>
              <div class="grid gap-4 sm:grid-cols-2">
                <div>
                  <label class="field-label" for="customerName">اسم العميل <span class="text-red-600">*</span></label>
                  <input id="customerName" class="input" dir="auto" formControlName="customerName" placeholder="مثال: شركة النور للمقاولات" [class.input-error]="invalid('customerName')" />
                  @if (invalid('customerName')) {
                    <p class="field-error">اسم العميل مطلوب</p>
                  }
                </div>
                <div>
                  <label class="field-label" for="customerPhone">رقم هاتف العميل <span class="field-optional">(اختياري)</span></label>
                  <input id="customerPhone" class="input text-left" dir="ltr" inputmode="tel" formControlName="customerPhone" placeholder="01xxxxxxxxx" />
                </div>
                <div>
                  <label class="field-label" for="projectName">
                    اسم المشروع
                    @if (projectRequired()) {
                      <span class="text-red-600">*</span>
                    } @else {
                      <span class="field-optional">(اختياري)</span>
                    }
                  </label>
                  <input id="projectName" class="input" dir="auto" formControlName="projectName" placeholder="مثال: تشطيب فيلا التجمع الخامس" [class.input-error]="invalid('projectName')" />
                  @if (invalid('projectName')) {
                    <p class="field-error">اسم المشروع مطلوب</p>
                  }
                </div>
                <div>
                  <label class="field-label" for="projectAddress">عنوان المشروع <span class="field-optional">(اختياري)</span></label>
                  <input id="projectAddress" class="input" dir="auto" formControlName="projectAddress" />
                </div>
              </div>
            </section>

            <section class="card">
              <div class="mb-4 flex items-baseline justify-between gap-3">
                <h2 class="card-title mb-0">البنود</h2>
                @if (itemsError()) {
                  <p class="field-error mt-0">{{ itemsError() }}</p>
                }
              </div>
              <app-items-table
                [items]="form.controls.items"
                [measured]="meta().measured"
                [rowTotals]="rowTotals()"
                [showErrors]="submitted()"
              />
            </section>

            <section class="card">
              <h2 class="card-title">ملاحظات {{ type() === 'quotation' ? 'وشروط' : '' }}</h2>
              <div class="grid gap-4">
                @if (type() === 'quotation') {
                  <div>
                    <label class="field-label" for="validity">مدة صلاحية العرض <span class="field-optional">(اختياري)</span></label>
                    <input id="validity" class="input" dir="auto" formControlName="validity" placeholder="مثال: 15 يوم من تاريخه" />
                  </div>
                }
                <div>
                  <label class="field-label" for="notes">ملاحظات <span class="field-optional">(اختياري)</span></label>
                  <textarea id="notes" rows="3" class="input leading-7" dir="auto" formControlName="notes"></textarea>
                </div>
                @if (type() === 'quotation') {
                  <div>
                    <label class="field-label" for="terms">الشروط والأحكام <span class="field-optional">(اختياري)</span></label>
                    <textarea id="terms" rows="4" class="input leading-7" dir="auto" formControlName="terms"></textarea>
                  </div>
                }
              </div>
            </section>
          </div>

          <aside class="lg:sticky lg:top-6 lg:self-start">
            <div class="card">
              <p class="text-sm text-slate-500">الإجمالي</p>
              <p class="mt-1 text-3xl font-bold text-navy tabular-nums" dir="ltr">{{ grandTotal() | egp: false }}</p>
              <p class="text-sm font-semibold text-slate-500">جنيه مصري (EGP)</p>
              <dl class="mt-4 space-y-2 border-t border-slate-100 pt-4 text-sm">
                <div class="flex justify-between"><dt class="text-slate-500">عدد البنود</dt><dd class="font-semibold text-navy">{{ filledCount() }}</dd></div>
                @if (lastSaved()) {
                  <div class="flex justify-between"><dt class="text-slate-500">آخر حفظ</dt><dd class="font-semibold text-navy">{{ lastSaved() | arDate }}</dd></div>
                }
              </dl>
              <div class="mt-5 grid gap-2">
                <button type="submit" class="btn btn-primary w-full" [disabled]="busy()">
                  <app-icon name="download" [size]="18" /> حفظ وتحميل PDF
                </button>
                <button type="button" class="btn btn-secondary w-full" [disabled]="busy()" (click)="saveAndPreview()">
                  <app-icon name="eye" [size]="18" /> حفظ ومعاينة
                </button>
                <button type="button" class="btn btn-ghost w-full" [disabled]="busy()" (click)="saveOnly()">
                  <app-icon name="save" [size]="18" /> حفظ فقط
                </button>
              </div>
              @if (busy()) {
                <p class="mt-3 text-center text-sm text-slate-500">جاري التنفيذ…</p>
              }
            </div>
            @if (docId()) {
              <div class="card mt-4">
                <app-copy-actions [sourceType]="type()" [sourceId]="docId()!" [compact]="true" />
              </div>
              <p class="mt-3 flex gap-2 px-1 text-xs leading-5 text-slate-500">
                <app-icon name="shield" [size]="16" />
                بيانات الشركة في هذا المستند محفوظة كما كانت وقت إنشائه، ولا تتغير بتعديل إعدادات الشركة.
              </p>
            }
          </aside>
        </div>

        <div class="fixed inset-x-0 bottom-0 z-30 flex items-center gap-3 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur lg:hidden">
          <div class="min-w-0 flex-1">
            <p class="text-xs text-slate-500">الإجمالي</p>
            <p class="truncate text-lg font-bold text-navy tabular-nums" dir="ltr">{{ grandTotal() | egp }}</p>
          </div>
          <button type="button" class="btn btn-secondary px-3" [disabled]="busy()" (click)="saveAndPreview()" aria-label="حفظ ومعاينة">
            <app-icon name="eye" [size]="18" />
          </button>
          <button type="submit" class="btn btn-primary" [disabled]="busy()">
            <app-icon name="download" [size]="18" /> حفظ وتحميل
          </button>
        </div>
      </form>
    }
  `,
})
export class DocumentEditorComponent implements OnInit, CanLeave {
  private readonly documents = inject(DocumentService);
  private readonly numbering = inject(DocumentNumberingService);
  private readonly settings = inject(CompanySettingsService);
  private readonly actions = inject(DocumentActionsService);
  private readonly ui = inject(UiService);
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** From route data. */
  readonly type = input.required<DocumentType>();
  /** From the `:id` route parameter (undefined for new documents). */
  readonly id = input<string>();
  /** Query param `?from=<type>:<id>` — pre-fill a new document from a saved one. */
  readonly from = input<string>();

  protected readonly meta = computed(() => DOCUMENT_TYPES[this.type()]);
  protected readonly projectRequired = computed(() => this.type() !== 'quotation');

  protected readonly docId = signal<string | null>(null);
  protected readonly loading = signal(true);
  protected readonly notFound = signal(false);
  protected readonly saving = signal(false);
  protected readonly submitted = signal(false);
  protected readonly numberError = signal<string | null>(null);
  protected readonly itemsError = signal<string | null>(null);
  protected readonly lastSaved = signal<string | null>(null);
  protected readonly copiedFrom = signal<string | null>(null);
  protected readonly busy = computed(() => this.saving() || this.actions.busy());

  private existing: AppDocument | null = null;

  readonly form = new FormGroup({
    number: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    date: new FormControl(todayIso(), { nonNullable: true, validators: [Validators.required] }),
    customerName: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    customerPhone: new FormControl('', { nonNullable: true }),
    projectName: new FormControl('', { nonNullable: true }),
    projectAddress: new FormControl('', { nonNullable: true }),
    notes: new FormControl('', { nonNullable: true }),
    terms: new FormControl('', { nonNullable: true }),
    validity: new FormControl('', { nonNullable: true }),
    items: new FormArray<ItemGroup>([createItemGroup()]),
  });

  private readonly values = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() });

  protected readonly rowTotals = computed(() =>
    ((this.values().items ?? []) as ItemValue[]).map((v) => itemTotal(v, this.meta().measured)),
  );
  protected readonly grandTotal = computed(() => sumMoney(this.rowTotals()));
  protected readonly filledCount = computed(
    () => ((this.values().items ?? []) as ItemValue[]).filter((v) => !isBlankItem(v, this.meta().measured)).length,
  );

  constructor() {
    this.form.controls.number.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.numberError.set(null));
    this.form.controls.items.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.itemsError.set(null));
    // Keep the suggested number in the document's year while it has not been edited by hand.
    this.form.controls.date.valueChanges.pipe(takeUntilDestroyed()).subscribe(async (date) => {
      const year = Number(date?.slice(0, 4));
      if (!this.docId() && this.form.controls.number.pristine && year > 1999) {
        const next = await this.numbering.next(this.type(), year);
        if (this.form.controls.number.pristine) this.form.controls.number.setValue(next, { emitEvent: false });
      }
    });
  }

  async ngOnInit(): Promise<void> {
    if (this.projectRequired()) this.form.controls.projectName.addValidators(Validators.required);
    try {
      const id = this.id();
      if (id) await this.loadExisting(id);
      else await this.initNew();
    } catch (err) {
      this.ui.error(errorMessage(err, 'تعذر تحميل البيانات المحلية.'));
    } finally {
      this.loading.set(false);
    }
  }

  private async loadExisting(id: string): Promise<void> {
    const doc = await this.documents.get(this.type(), id);
    if (!doc) {
      this.notFound.set(true);
      return;
    }
    this.existing = doc;
    this.docId.set(doc.id);
    this.lastSaved.set(doc.updatedAt);
    this.patch(doc);
  }

  private async initNew(): Promise<void> {
    this.existing = null;
    this.docId.set(null);
    this.lastSaved.set(null);
    this.submitted.set(false);
    this.numberError.set(null);
    this.itemsError.set(null);
    const s = this.settings.settings();
    const date = todayIso();
    const number = await this.numbering.next(this.type(), Number(date.slice(0, 4)));
    this.form.reset({
      number,
      date,
      customerName: '',
      customerPhone: '',
      projectName: '',
      projectAddress: '',
      notes: s?.defaultNotes ?? '',
      terms: this.type() === 'quotation' ? (s?.defaultQuotationTerms ?? '') : '',
      validity: this.type() === 'quotation' ? (s?.defaultQuotationValidity ?? '') : '',
    });
    this.setItems([createItemGroup()]);
    await this.applySource();
    this.form.markAsPristine();
  }

  /** Copies customer, project, items and notes from `?from=type:id` into the new document. */
  private async applySource(): Promise<void> {
    this.copiedFrom.set(null);
    const [srcType, srcId] = (this.from() ?? '').split(':');
    if (!isDocumentType(srcType) || !srcId) return;
    const src = await this.documents.get(srcType, srcId);
    if (!src) {
      this.ui.error('المستند المطلوب النسخ منه غير موجود.');
      return;
    }
    const v = this.form.getRawValue();
    this.form.patchValue({
      customerName: src.customer.name,
      customerPhone: src.customer.phone,
      projectName: src.project.name,
      projectAddress: src.project.address,
      notes: src.notes || v.notes,
      terms: this.type() === 'quotation' && src.type === 'quotation' ? src.terms || v.terms : v.terms,
      validity: this.type() === 'quotation' && src.type === 'quotation' ? src.validity || v.validity : v.validity,
    });
    const groups = this.convertItems(src).map((i) => createItemGroup(i));
    this.setItems(groups.length ? groups : [createItemGroup()]);
    this.copiedFrom.set(src.number);
  }

  /**
   * Same kind → copied as is (new ids). Quotation → invoice/statement: 1 × price, so the total is kept.
   * Invoice/statement → quotation: the line total becomes the price.
   */
  private convertItems(src: AppDocument): Partial<PricedItem & MeasuredItem>[] {
    const targetMeasured = this.meta().measured;
    if (src.type === 'quotation') {
      return src.items.map((i) =>
        targetMeasured
          ? { id: createId(), description: i.description, quantity: 1, unitPrice: i.price }
          : { id: createId(), description: i.description, price: i.price },
      );
    }
    return src.items.map((i) =>
      targetMeasured
        ? { id: createId(), description: i.description, quantity: i.quantity, unitPrice: i.unitPrice }
        : { id: createId(), description: i.description, price: i.total },
    );
  }

  private patch(doc: AppDocument): void {
    this.form.reset({
      number: doc.number,
      date: doc.date,
      customerName: doc.customer.name,
      customerPhone: doc.customer.phone,
      projectName: doc.project.name,
      projectAddress: doc.project.address,
      notes: doc.notes,
      terms: doc.type === 'quotation' ? doc.terms : '',
      validity: doc.type === 'quotation' ? doc.validity : '',
    });
    const groups = (doc.items as (PricedItem | MeasuredItem)[]).map((i) => createItemGroup(i));
    this.setItems(groups.length ? groups : [createItemGroup()]);
    this.form.markAsPristine();
  }

  private setItems(groups: ItemGroup[]): void {
    const arr = this.form.controls.items;
    arr.clear({ emitEvent: false });
    groups.forEach((g) => arr.push(g, { emitEvent: false }));
    arr.updateValueAndValidity();
  }

  protected invalid(name: 'number' | 'date' | 'customerName' | 'projectName'): boolean {
    const c = this.form.controls[name];
    return c.invalid && (c.touched || this.submitted());
  }

  /** Validates and converts the form into a document. Returns null (and shows errors) when invalid. */
  private buildDocument(): AppDocument | null {
    this.submitted.set(true);
    this.form.markAllAsTouched();
    const v = this.form.getRawValue();
    const measured = this.meta().measured;
    const rows = v.items.filter((i) => !isBlankItem(i, measured));
    let itemsProblem: string | null = null;
    if (!rows.length) itemsProblem = 'أضف بنداً واحداً على الأقل';
    else if (rows.some((r) => !r.description.trim())) itemsProblem = 'اكتب وصف كل بند';
    this.itemsError.set(itemsProblem);
    const dateOk = isValidIsoDate(v.date);
    if (this.form.invalid || itemsProblem || !dateOk) {
      if (!dateOk) this.form.controls.date.setErrors({ date: true });
      this.ui.error('راجع الحقول المطلوبة المُعلَّمة باللون الأحمر.');
      setTimeout(() => this.host.nativeElement.querySelector<HTMLElement>('.input-error, .field-error')?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
      return null;
    }

    const now = new Date().toISOString();
    const base = {
      id: this.existing?.id ?? createId(),
      number: v.number.trim(),
      date: v.date,
      customer: { name: v.customerName, phone: v.customerPhone },
      project: { name: v.projectName, address: v.projectAddress },
      notes: v.notes,
      currency: 'EGP' as const,
      grandTotal: 0,
      companySnapshot: this.existing?.companySnapshot ?? this.settings.snapshot(),
      createdAt: this.existing?.createdAt ?? now,
      updatedAt: now,
    };
    if (this.type() === 'quotation') {
      return {
        ...base,
        type: 'quotation',
        terms: v.terms,
        validity: v.validity,
        items: rows.map((r) => ({ id: r.id, description: r.description, price: toNumber(r.price) })),
      };
    }
    const items: MeasuredItem[] = rows.map((r) => {
      const quantity = toNumber(r.quantity);
      const unitPrice = toNumber(r.unitPrice);
      return { id: r.id, description: r.description, quantity, unitPrice, total: lineTotal(quantity, unitPrice) };
    });
    return { ...base, type: this.type() as 'invoice' | 'measurement', items } as AppDocument;
  }

  private async persist(silent = false): Promise<AppDocument | null> {
    if (this.busy()) return null;
    const doc = this.buildDocument();
    if (!doc) return null;
    this.saving.set(true);
    try {
      const saved = await this.documents.save(doc);
      const wasNew = !this.existing;
      this.existing = saved;
      this.docId.set(saved.id);
      this.lastSaved.set(saved.updatedAt);
      this.patch(saved);
      this.submitted.set(false);
      if (wasNew) void this.router.navigate([this.meta().route, saved.id], { replaceUrl: true });
      if (!silent) this.ui.success(`تم حفظ ${this.meta().labelAr} ${saved.number}`);
      return saved;
    } catch (err) {
      if (err instanceof DuplicateNumberError) {
        this.numberError.set(err.message);
        this.host.nativeElement.querySelector<HTMLElement>('#number')?.focus();
      }
      this.ui.error(errorMessage(err, 'تعذر حفظ المستند.'));
      return null;
    } finally {
      this.saving.set(false);
    }
  }

  protected async saveOnly(): Promise<void> {
    await this.persist();
  }

  protected async saveAndPreview(): Promise<void> {
    const saved = await this.persist(true);
    if (saved) await this.actions.previewDocument(saved);
  }

  protected async saveAndDownload(): Promise<void> {
    const saved = await this.persist(true);
    if (saved) await this.actions.downloadDocument(saved);
  }

  protected startNew(): void {
    void this.router.navigate([this.meta().route, 'new']);
  }

  async canLeave(): Promise<boolean> {
    if (!this.form.dirty) return true;
    return this.ui.confirm({
      title: 'تغييرات غير محفوظة',
      message: 'لديك تعديلات لم يتم حفظها في هذا المستند. هل تريد المغادرة بدون حفظ؟',
      confirmText: 'مغادرة بدون حفظ',
      cancelText: 'البقاء',
      danger: true,
    });
  }

  protected onBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.form.dirty) event.preventDefault();
  }
}
