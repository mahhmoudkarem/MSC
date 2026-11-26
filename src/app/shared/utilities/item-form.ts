import { FormArray, FormControl, FormGroup } from '@angular/forms';
import { MeasuredItem, PricedItem } from '../../core/models/document.models';
import { createId } from './id.utils';
import { lineTotal, toNumber } from './number.utils';

/** One editable line. Numeric values stay strings while editing (Arabic digits allowed). */
export type ItemGroup = FormGroup<{
  id: FormControl<string>;
  description: FormControl<string>;
  price: FormControl<string>;
  quantity: FormControl<string>;
  unitPrice: FormControl<string>;
}>;

export type ItemsArray = FormArray<ItemGroup>;

export interface ItemValue {
  id?: string;
  description?: string;
  price?: string;
  quantity?: string;
  unitPrice?: string;
}

const num = (n: number | undefined) => (n === undefined || n === null ? '' : String(n));

export function createItemGroup(item?: Partial<PricedItem & MeasuredItem>): ItemGroup {
  return new FormGroup({
    id: new FormControl(item?.id ?? createId(), { nonNullable: true }),
    description: new FormControl(item?.description ?? '', { nonNullable: true }),
    price: new FormControl(num(item?.price), { nonNullable: true }),
    quantity: new FormControl(num(item?.quantity), { nonNullable: true }),
    unitPrice: new FormControl(num(item?.unitPrice), { nonNullable: true }),
  });
}

export function isBlankItem(v: ItemValue, measured: boolean): boolean {
  const desc = (v.description ?? '').trim();
  if (measured) return !desc && !toNumber(v.quantity) && !toNumber(v.unitPrice);
  return !desc && !toNumber(v.price);
}

export function itemTotal(v: ItemValue, measured: boolean): number {
  return measured ? lineTotal(toNumber(v.quantity), toNumber(v.unitPrice)) : toNumber(v.price);
}
