import { ChangeDetectionStrategy, Component, ElementRef, inject, input } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { IconComponent } from './icon.component';
import { EgpPipe } from '../pipes/format.pipes';
import { DecimalInputDirective } from '../directives/decimal-input.directive';
import { AutoGrowDirective } from '../directives/auto-grow.directive';
import { ItemsArray, createItemGroup } from '../utilities/item-form';
import { UiService } from '../../core/services/ui.service';

/**
 * Reusable items table.
 *  - measured = false → quotation: البند | السعر
 *  - measured = true  → invoice / statement: البند | المتر | سعر المتر | الإجمالي
 */
@Component({
  selector: 'app-items-table',
  imports: [ReactiveFormsModule, IconComponent, EgpPipe, DecimalInputDirective, AutoGrowDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="hidden gap-3 rounded-lg bg-navy px-3 py-2.5 text-sm font-semibold text-white md:grid"
      [class]="measured() ? 'md:grid-cols-[2.25rem_minmax(0,1fr)_7rem_8.5rem_9rem_2.5rem]' : 'md:grid-cols-[2.25rem_minmax(0,1fr)_10rem_2.5rem]'"
    >
      <span class="text-center">#</span>
      <span>البند</span>
      @if (measured()) {
        <span>المتر</span>
        <span>سعر المتر</span>
        <span>الإجمالي</span>
      } @else {
        <span>السعر</span>
      }
      <span></span>
    </div>

    <div class="divide-y divide-slate-100">
      @for (row of items().controls; track row.controls.id.value; let i = $index) {
        <div
          class="grid grid-cols-2 gap-x-3 gap-y-2 py-3 md:items-start md:gap-3 md:px-3"
          [class]="measured() ? 'md:grid-cols-[2.25rem_minmax(0,1fr)_7rem_8.5rem_9rem_2.5rem]' : 'md:grid-cols-[2.25rem_minmax(0,1fr)_10rem_2.5rem]'"
          [formGroup]="row"
        >
          <span class="col-span-1 flex items-center text-sm font-semibold text-slate-400 md:col-span-1 md:h-11 md:justify-center">
            <span class="md:hidden">بند&nbsp;</span>{{ i + 1 }}
          </span>
          <div class="col-span-1 flex justify-end md:hidden">
            <button type="button" class="btn-icon text-slate-400 hover:text-red-700" (click)="remove(i)" [attr.aria-label]="'حذف البند ' + (i + 1)">
              <app-icon name="trash" [size]="18" />
            </button>
          </div>

          <div class="col-span-2 md:col-span-1">
            <label class="field-label md:sr-only" [for]="'desc-' + i">البند</label>
            <textarea
              appAutoGrow
              class="input min-h-11 resize-none leading-7"
              [id]="'desc-' + i"
              formControlName="description"
              dir="auto"
              placeholder="مثال: توريد وتركيب رخام أرضيات"
              [class.input-error]="showErrors() && !row.controls.description.value.trim()"
            ></textarea>
          </div>

          @if (measured()) {
            <div>
              <label class="field-label md:sr-only" [for]="'qty-' + i">المتر</label>
              <input appDecimalInput class="input text-left" [id]="'qty-' + i" formControlName="quantity" placeholder="0" />
            </div>
            <div>
              <label class="field-label md:sr-only" [for]="'up-' + i">سعر المتر</label>
              <input appDecimalInput class="input text-left" [id]="'up-' + i" formControlName="unitPrice" placeholder="0.00" />
            </div>
            <div class="col-span-2 flex items-center justify-between rounded-lg bg-mist px-3 md:col-span-1 md:h-11 md:justify-end">
              <span class="text-sm text-slate-500 md:hidden">الإجمالي</span>
              <span class="font-bold text-navy tabular-nums" dir="ltr">{{ rowTotals()[i] ?? 0 | egp: false }}</span>
            </div>
          } @else {
            <div class="col-span-2 md:col-span-1">
              <label class="field-label md:sr-only" [for]="'price-' + i">السعر</label>
              <input appDecimalInput class="input text-left" [id]="'price-' + i" formControlName="price" placeholder="0.00" />
            </div>
          }

          <div class="hidden md:flex md:h-11 md:items-center md:justify-center">
            <button type="button" class="btn-icon text-slate-400 hover:text-red-700" (click)="remove(i)" [attr.aria-label]="'حذف البند ' + (i + 1)">
              <app-icon name="trash" [size]="18" />
            </button>
          </div>
        </div>
      }
    </div>

    <div class="mt-3 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3">
      <button type="button" class="btn btn-secondary" (click)="add()">
        <app-icon name="plus" [size]="18" /> إضافة بند
      </button>
      <span class="text-sm text-slate-500">يمكنك كتابة الأرقام بالعربي أو الإنجليزي، مع الكسور العشرية.</span>
    </div>
  `,
})
export class ItemsTableComponent {
  private readonly ui = inject(UiService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly items = input.required<ItemsArray>();
  readonly measured = input(false);
  readonly rowTotals = input<number[]>([]);
  readonly showErrors = input(false);

  add(): void {
    this.items().push(createItemGroup());
    this.items().markAsDirty();
    const index = this.items().length - 1;
    setTimeout(() => this.host.nativeElement.querySelector<HTMLTextAreaElement>(`#desc-${index}`)?.focus());
  }

  remove(index: number): void {
    const arr = this.items();
    const removed = arr.at(index);
    if (arr.length === 1) {
      arr.setControl(0, createItemGroup());
    } else {
      arr.removeAt(index);
    }
    arr.markAsDirty();
    const hadContent = !!(removed.value.description || removed.value.price || removed.value.quantity || removed.value.unitPrice);
    if (hadContent) {
      this.ui.toast(`تم حذف البند ${index + 1}`, 'info', {
        label: 'تراجع',
        run: () => {
          if (arr.length === 1 && !arr.at(0).value.description && index === 0) arr.setControl(0, removed);
          else arr.insert(Math.min(index, arr.length), removed);
        },
      });
    }
  }
}
