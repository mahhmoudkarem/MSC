import { Injectable, inject, signal } from '@angular/core';
import {
  AppDocument,
  DocumentIndexEntry,
  DocumentType,
  MeasuredItem,
  PricedItem,
} from '../models/document.models';
import { DOCUMENT_TYPES } from '../models/document-types';
import { IndexedDbService, StorageError } from './indexed-db.service';
import { DocumentNumberingService } from './document-numbering.service';
import { lineTotal, roundMoney, sumMoney } from '../../shared/utilities/number.utils';
import { createId } from '../../shared/utilities/id.utils';

export class DuplicateNumberError extends Error {
  constructor(readonly number: string) {
    super(`رقم المستند ${number} مستخدم بالفعل. اختر رقماً آخر.`);
    this.name = 'DuplicateNumberError';
  }
}

@Injectable({ providedIn: 'root' })
export class DocumentService {
  private readonly idb = inject(IndexedDbService);
  private readonly numbering = inject(DocumentNumberingService);

  /** Bumped after every write so lists (dashboard, history) can refresh. */
  readonly revision = signal(0);

  async listIndex(): Promise<DocumentIndexEntry[]> {
    const db = await this.idb.db();
    const all = await db.getAll('documents');
    return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async get(type: DocumentType, id: string): Promise<AppDocument | undefined> {
    const db = await this.idb.db();
    return (await db.get(DOCUMENT_TYPES[type].store, id)) as AppDocument | undefined;
  }

  async isNumberTaken(type: DocumentType, number: string, excludeId?: string): Promise<boolean> {
    const db = await this.idb.db();
    const key = await db.getKeyFromIndex(DOCUMENT_TYPES[type].store, 'number', number.trim());
    return key !== undefined && key !== excludeId;
  }

  /**
   * Inserts or updates a document. Totals are recalculated here so stored data
   * is always consistent. The company snapshot is set once on creation and
   * never replaced on edit.
   */
  async save(doc: AppDocument): Promise<AppDocument> {
    const normalized = this.normalize(doc);
    const meta = DOCUMENT_TYPES[normalized.type];
    const db = await this.idb.db();
    const tx = db.transaction([meta.store, 'documents', 'counters'], 'readwrite');
    // Aborting on validation errors rejects tx.done; handle it so it is not reported as unhandled.
    tx.done.catch(() => undefined);
    try {
      const store = tx.objectStore(meta.store);
      const existingKey = await store.index('number').getKey(normalized.number);
      if (existingKey !== undefined && existingKey !== normalized.id) {
        throw new DuplicateNumberError(normalized.number);
      }
      const previous = (await store.get(normalized.id)) as AppDocument | undefined;
      if (previous) {
        normalized.createdAt = previous.createdAt;
        normalized.companySnapshot = previous.companySnapshot;
      }
      await store.put(normalized as never);
      await tx.objectStore('documents').put(this.toIndex(normalized));

      const counters = tx.objectStore('counters');
      const parsed = this.numbering.parse(normalized.type, normalized.number);
      if (parsed) {
        const current = await counters.get(this.numbering.counterKey(normalized.type, parsed.year));
        const advanced = this.numbering.advancedCounter(normalized.type, normalized.number, current);
        if (advanced) await counters.put(advanced);
      }
      await tx.done;
    } catch (err) {
      try {
        tx.abort();
      } catch {
        /* already finished */
      }
      if (err instanceof DuplicateNumberError) throw err;
      if (err instanceof DOMException && err.name === 'ConstraintError') {
        throw new DuplicateNumberError(normalized.number);
      }
      if (err instanceof DOMException && err.name === 'QuotaExceededError') {
        throw new StorageError('مساحة التخزين في الجهاز ممتلئة. احذف بعض المستندات القديمة بعد عمل نسخة احتياطية.', err);
      }
      throw new StorageError('تعذر حفظ المستند. حاول مرة أخرى.', err);
    }
    this.revision.update((v) => v + 1);
    return normalized;
  }

  async delete(type: DocumentType, id: string): Promise<void> {
    const db = await this.idb.db();
    const tx = db.transaction([DOCUMENT_TYPES[type].store, 'documents'], 'readwrite');
    await Promise.all([tx.objectStore(DOCUMENT_TYPES[type].store).delete(id), tx.objectStore('documents').delete(id), tx.done]);
    this.revision.update((v) => v + 1);
  }

  toIndex(doc: AppDocument): DocumentIndexEntry {
    return {
      id: doc.id,
      type: doc.type,
      number: doc.number,
      customerName: doc.customer.name,
      projectName: doc.project.name,
      date: doc.date,
      grandTotal: doc.grandTotal,
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
    };
  }

  /** Prepares a document coming from a backup file: fills missing optional fields, keeps timestamps. */
  normalizeImported(doc: AppDocument): AppDocument {
    const createdAt = doc.createdAt || new Date().toISOString();
    return this.normalize(
      {
        ...doc,
        customer: { name: doc.customer?.name ?? '', phone: doc.customer?.phone ?? '' },
        project: { name: doc.project?.name ?? '', address: doc.project?.address ?? '' },
        notes: doc.notes ?? '',
        ...(doc.type === 'quotation' ? { terms: doc.terms ?? '', validity: doc.validity ?? '' } : {}),
        createdAt,
      } as AppDocument,
      doc.updatedAt || createdAt,
    );
  }

  /** Trims text, recalculates every line and the grand total. */
  normalize(doc: AppDocument, updatedAt = new Date().toISOString()): AppDocument {
    const common = {
      ...doc,
      number: doc.number.trim(),
      customer: { name: doc.customer.name.trim(), phone: doc.customer.phone.trim() },
      project: { name: doc.project.name.trim(), address: doc.project.address.trim() },
      notes: doc.notes.trim(),
      currency: 'EGP' as const,
      createdAt: doc.createdAt || updatedAt,
      updatedAt,
    };
    if (doc.type === 'quotation') {
      const items: PricedItem[] = doc.items.map((i) => ({
        id: i.id || createId(),
        description: i.description.trim(),
        price: roundMoney(i.price),
      }));
      return {
        ...common,
        type: 'quotation',
        items,
        terms: doc.terms.trim(),
        validity: doc.validity.trim(),
        grandTotal: sumMoney(items.map((i) => i.price)),
      };
    }
    const items: MeasuredItem[] = doc.items.map((i) => ({
      id: i.id || createId(),
      description: i.description.trim(),
      quantity: i.quantity,
      unitPrice: i.unitPrice,
      total: lineTotal(i.quantity, i.unitPrice),
    }));
    return { ...common, type: doc.type, items, grandTotal: sumMoney(items.map((i) => i.total)) } as AppDocument;
  }
}
