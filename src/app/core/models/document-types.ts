import { DocumentType } from './document.models';

export type DocumentStoreName = 'quotations' | 'invoices' | 'measurementStatements';

export interface DocumentTypeMeta {
  type: DocumentType;
  store: DocumentStoreName;
  prefix: string;
  /** Arabic UI name, e.g. "عرض سعر". */
  labelAr: string;
  pluralAr: string;
  /** "عرض سعر جديد" / "فاتورة جديدة" */
  newLabelAr: string;
  /** English title printed on the PDF. */
  titleEn: string;
  numberLabelEn: string;
  route: string;
  /** Items use quantity × unit price (true) or a single price per item (false). */
  measured: boolean;
}

export const DOCUMENT_TYPES: Record<DocumentType, DocumentTypeMeta> = {
  quotation: {
    type: 'quotation',
    store: 'quotations',
    prefix: 'QUO',
    labelAr: 'عرض سعر',
    pluralAr: 'عروض الأسعار',
    newLabelAr: 'عرض سعر جديد',
    titleEn: 'QUOTATION',
    numberLabelEn: 'Quotation No.',
    route: '/quotations',
    measured: false,
  },
  invoice: {
    type: 'invoice',
    store: 'invoices',
    prefix: 'INV',
    labelAr: 'فاتورة',
    pluralAr: 'الفواتير',
    newLabelAr: 'فاتورة جديدة',
    titleEn: 'INVOICE',
    numberLabelEn: 'Invoice No.',
    route: '/invoices',
    measured: true,
  },
  measurement: {
    type: 'measurement',
    store: 'measurementStatements',
    prefix: 'MS',
    labelAr: 'مستخلص',
    pluralAr: 'المستخلصات',
    newLabelAr: 'مستخلص جديد',
    titleEn: 'MEASUREMENT STATEMENT',
    numberLabelEn: 'Statement No.',
    route: '/measurements',
    measured: true,
  },
};

export const DOCUMENT_TYPE_LIST: DocumentType[] = ['quotation', 'invoice', 'measurement'];

export function isDocumentType(value: unknown): value is DocumentType {
  return value === 'quotation' || value === 'invoice' || value === 'measurement';
}
