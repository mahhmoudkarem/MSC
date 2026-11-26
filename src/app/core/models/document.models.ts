export type DocumentType = 'quotation' | 'invoice' | 'measurement';

export type Currency = 'EGP';

export interface SignatureSettings {
  /** Print the signatory name / title under "Authorized Signature". */
  showSignatoryName: boolean;
  signatoryName: string;
  signatoryTitle: string;
  /** Reserve a box for the company stamp. */
  showCompanyStamp: boolean;
  /** Add a "Customer Acceptance" signature block (quotations only). */
  showCustomerSignature: boolean;
}

export interface CompanySettings {
  id: 'company';
  nameEn: string;
  nameAr: string;
  address: string;
  phone: string;
  email: string;
  taxNumber: string;
  commercialRegNumber: string;
  additionalInfo: string;
  /** Logo normalised to a PNG data URL so it can be embedded in PDFs and snapshots. */
  logo: string;
  currency: Currency;
  defaultNotes: string;
  defaultQuotationTerms: string;
  defaultQuotationValidity: string;
  signature: SignatureSettings;
  updatedAt: string;
}

/** Frozen copy of the company data stored inside every document. */
export interface CompanySnapshot {
  nameEn: string;
  nameAr: string;
  address: string;
  phone: string;
  email: string;
  taxNumber: string;
  commercialRegNumber: string;
  additionalInfo: string;
  logo: string;
  signature: SignatureSettings;
  capturedAt: string;
}

export interface CustomerInfo {
  name: string;
  phone: string;
}

export interface ProjectInfo {
  name: string;
  address: string;
}

/** Quotation line: description + lump-sum price. */
export interface PricedItem {
  id: string;
  description: string;
  price: number;
}

/** Invoice / measurement statement line: meters × price per meter. */
export interface MeasuredItem {
  id: string;
  description: string;
  quantity: number;
  unitPrice: number;
  total: number;
}

interface DocumentBase {
  id: string;
  number: string;
  /** Document date, ISO yyyy-mm-dd. */
  date: string;
  customer: CustomerInfo;
  project: ProjectInfo;
  notes: string;
  currency: Currency;
  grandTotal: number;
  companySnapshot: CompanySnapshot;
  createdAt: string;
  updatedAt: string;
}

export interface Quotation extends DocumentBase {
  type: 'quotation';
  items: PricedItem[];
  terms: string;
  validity: string;
}

export interface Invoice extends DocumentBase {
  type: 'invoice';
  items: MeasuredItem[];
}

export interface MeasurementStatement extends DocumentBase {
  type: 'measurement';
  items: MeasuredItem[];
}

export type AppDocument = Quotation | Invoice | MeasurementStatement;

/** Lightweight row in the unified `documents` store used for history search. */
export interface DocumentIndexEntry {
  id: string;
  type: DocumentType;
  number: string;
  customerName: string;
  projectName: string;
  date: string;
  grandTotal: number;
  createdAt: string;
  updatedAt: string;
}

export interface NumberCounter {
  /** `${prefix}-${year}`, e.g. `INV-2026`. */
  key: string;
  type: DocumentType;
  year: number;
  last: number;
}

export interface MetaEntry {
  key: string;
  value: string;
}
