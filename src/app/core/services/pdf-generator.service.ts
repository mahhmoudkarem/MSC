import { Injectable } from '@angular/core';
import { jsPDF } from 'jspdf';
import { autoTable, CellHookData, RowInput } from 'jspdf-autotable';
import { AppDocument, CompanySnapshot } from '../models/document.models';
import { Project, WorkerWeekSummary } from '../models/project.models';
import { DOCUMENT_TYPES } from '../models/document-types';
import { prepareParagraphs, toVisual } from '../../shared/utilities/arabic-text';
import { dayMonth, dayNameEn, formatDateEn, todayIso } from '../../shared/utilities/date.utils';
import { formatMoney, formatQuantity } from '../../shared/utilities/number.utils';
import { arrayBufferToBase64 } from '../../shared/utilities/file.utils';

type RGB = [number, number, number];
type Align = 'left' | 'right' | 'center' | 'auto';

const FONT = 'IBMPlexSansArabic';
const FONT_FILES = {
  normal: '/fonts/IBMPlexSansArabic-Regular.ttf',
  bold: '/fonts/IBMPlexSansArabic-Bold.ttf',
} as const;

const NAVY: RGB = [8, 36, 75];
const BLUE: RGB = [19, 103, 207];
const INK: RGB = [27, 37, 51];
const MUTED: RGB = [96, 110, 130];
const LIGHT: RGB = [244, 246, 249];
const LINE: RGB = [222, 227, 235];

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const M = 40; // side margin
const W = PAGE_W - M * 2; // content width
const CONT_TOP = 78; // content start on continuation pages
const BOTTOM = 62; // reserved for footer

let builtInArabicDisabled = false;

/**
 * jsPDF ships a naive Arabic shaper + bidi pass that runs on every text() call.
 * It breaks joined letters and mixed Arabic/English, so we remove those hooks
 * and feed jsPDF text that is already shaped and in visual order.
 */
function disableBuiltInArabicProcessing(): void {
  if (builtInArabicDisabled) return;
  const api = (jsPDF as unknown as { API: { events: [string, unknown][]; processArabic?: unknown } }).API;
  const events = api.events;
  for (let i = events.length - 1; i >= 0; i--) {
    const [name, fn] = events[i];
    const isArabicShaper = name === 'preProcessText' && fn === api.processArabic;
    const isBidi = name === 'postProcessText' && String(fn).includes('doBidiReorder');
    if (isArabicShaper || isBidi) events.splice(i, 1);
  }
  builtInArabicDisabled = true;
}

export interface WorkerReportInput {
  project: Project;
  /** Current company settings (reports are generated on demand, not stored). */
  company: CompanySnapshot;
  /** The 7 dates of the week (Saturday → Friday). */
  dates: string[];
  summaries: WorkerWeekSummary[];
}

interface TextOpts {
  size: number;
  bold?: boolean;
  color?: RGB;
  align?: Align;
  lineHeight?: number;
}

@Injectable({ providedIn: 'root' })
export class PdfGeneratorService {
  private fontsPromise: Promise<Record<'normal' | 'bold', string>> | null = null;

  /** Loads the embedded Arabic/Latin font once (served from the SW cache when offline). */
  private loadFonts(): Promise<Record<'normal' | 'bold', string>> {
    if (!this.fontsPromise) {
      this.fontsPromise = Promise.all(
        (['normal', 'bold'] as const).map(async (style) => {
          const res = await fetch(FONT_FILES[style]);
          if (!res.ok) throw new Error(`Font ${style} failed: ${res.status}`);
          return [style, arrayBufferToBase64(await res.arrayBuffer())] as const;
        }),
      )
        .then((entries) => Object.fromEntries(entries) as Record<'normal' | 'bold', string>)
        .catch((err) => {
          this.fontsPromise = null;
          throw err;
        });
    }
    return this.fontsPromise;
  }

  /** New A4 document with the embedded Arabic/Latin font registered. */
  private async createPdf(): Promise<jsPDF> {
    disableBuiltInArabicProcessing();
    const fonts = await this.loadFonts();
    const pdf = new jsPDF({ unit: 'pt', format: 'a4', compress: true });
    pdf.addFileToVFS('IBMPlexSansArabic-Regular.ttf', fonts.normal);
    pdf.addFileToVFS('IBMPlexSansArabic-Bold.ttf', fonts.bold);
    pdf.addFont('IBMPlexSansArabic-Regular.ttf', FONT, 'normal');
    pdf.addFont('IBMPlexSansArabic-Bold.ttf', FONT, 'bold');
    pdf.setFont(FONT, 'normal');
    return pdf;
  }

  /** Weekly report: how much each worker on a project was paid, day by day. */
  async generateWorkerReport(input: WorkerReportInput): Promise<Blob> {
    const pdf = await this.createPdf();
    pdf.setProperties({
      title: `Weekly Payments Report – ${input.project.name}`,
      subject: 'WEEKLY PAYMENTS REPORT',
      author: input.company.nameEn,
      creator: 'MSC Documents',
    });
    const ctx = new WorkerReportLayout(pdf, input);
    let y = ctx.firstPageHeader();
    y = ctx.projectBoxes(y + 16);
    y = ctx.summaryTable(y + 18);
    y = ctx.totalBand(y + 14);
    y = ctx.detailsTable(y + 22);
    ctx.signatures(y + 26);
    ctx.footers();
    return pdf.output('blob');
  }

  async generate(document: AppDocument): Promise<Blob> {
    const pdf = await this.createPdf();

    const meta = DOCUMENT_TYPES[document.type];
    const company = document.companySnapshot;
    pdf.setProperties({
      title: `${meta.titleEn} ${document.number}`,
      subject: meta.titleEn,
      author: company.nameEn,
      creator: 'MSC Documents',
    });

    const ctx = new DocumentLayout(pdf, document);
    let y = ctx.firstPageHeader();
    y = ctx.partyBoxes(y + 16);
    y = ctx.itemsTable(y + 18);
    y = ctx.totals(y + 14);
    if (document.notes) y = ctx.section('Notes', document.notes, y + 18);
    if (document.type === 'quotation' && document.terms) {
      y = ctx.section('Terms & Conditions', document.terms, y + 14);
    }
    ctx.signatures(y + 26, document.type === 'quotation');
    ctx.footers();

    return pdf.output('blob');
  }
}

export interface PdfHeader {
  /** Big English title, e.g. "INVOICE". */
  titleEn: string;
  /** Short reference repeated on continuation pages and in the footer. */
  reference: string;
  /** Label / value pairs shown beside the title. */
  metaRows: [string, string][];
}

/** Shared drawing helpers: company header, Arabic-aware text, sections, signatures, footers. */
export class PdfLayout {
  constructor(
    protected readonly pdf: jsPDF,
    protected readonly company: CompanySnapshot,
    protected readonly header: PdfHeader,
  ) {}

  // ---------- text primitives ----------

  protected setText(o: TextOpts): void {
    this.pdf.setFont(FONT, o.bold ? 'bold' : 'normal');
    this.pdf.setFontSize(o.size);
    this.pdf.setTextColor(...(o.color ?? INK));
  }

  /** Lines prepared for drawing (wrapped in logical order, then shaped + reordered). */
  protected lines(text: string, width: number, o: TextOpts) {
    this.setText(o);
    return prepareParagraphs(text, width, (s) => this.pdf.getTextWidth(s));
  }

  protected lineH(o: TextOpts): number {
    return o.size * (o.lineHeight ?? 1.4);
  }

  measure(text: string, width: number, o: TextOpts): number {
    return this.lines(text, width, o).length * this.lineH(o);
  }

  /** Draws wrapped text inside [x, x+width]; `auto` aligns RTL paragraphs to the right. */
  text(text: string, x: number, y: number, width: number, o: TextOpts): number {
    const lines = this.lines(text, width, o);
    const lh = this.lineH(o);
    for (const line of lines) {
      const align = o.align && o.align !== 'auto' ? o.align : line.direction === 'rtl' ? 'right' : 'left';
      const tx = align === 'right' ? x + width : align === 'center' ? x + width / 2 : x;
      this.pdf.text(line.text, tx, y, { align, baseline: 'top' });
      y += lh;
    }
    return y;
  }

  /** Single line, no wrapping. */
  protected label(text: string, x: number, y: number, o: TextOpts & { align?: 'left' | 'right' | 'center' }): void {
    this.setText(o);
    this.pdf.text(toVisual(text), x, y, { align: o.align ?? 'left', baseline: 'top' });
  }

  // ---------- page furniture ----------

  protected logoSize(maxW: number, maxH: number): { w: number; h: number } | null {
    if (!this.company.logo) return null;
    try {
      const props = this.pdf.getImageProperties(this.company.logo);
      const scale = Math.min(maxW / props.width, maxH / props.height);
      return { w: props.width * scale, h: props.height * scale };
    } catch {
      return null;
    }
  }

  protected drawLogo(x: number, y: number, maxW: number, maxH: number): number {
    const size = this.logoSize(maxW, maxH);
    if (!size) return 0;
    try {
      this.pdf.addImage(this.company.logo, 'PNG', x, y, size.w, size.h, undefined, 'FAST');
      return size.h;
    } catch {
      return 0;
    }
  }

  protected brandBar(): void {
    this.pdf.setFillColor(...NAVY);
    this.pdf.rect(0, 0, PAGE_W * 0.78, 6, 'F');
    this.pdf.setFillColor(...BLUE);
    this.pdf.rect(PAGE_W * 0.78, 0, PAGE_W * 0.22, 6, 'F');
  }

  firstPageHeader(): number {
    this.brandBar();
    const top = 30;
    const logoH = this.drawLogo(M, top, 100, 82);

    // Company block, right aligned.
    const bx = PAGE_W - M - 290;
    let y = top + 2;
    y = this.text(this.company.nameEn || ' ', bx, y, 290, { size: 13.5, bold: true, color: NAVY, align: 'right' });
    if (this.company.nameAr) {
      y = this.text(this.company.nameAr, bx, y + 1, 290, { size: 11, bold: true, color: NAVY, align: 'right' });
    }
    y += 4;
    const info: string[] = [];
    if (this.company.address) info.push(this.company.address);
    const contact = [this.company.phone && `Tel: ${this.company.phone}`, this.company.email && `Email: ${this.company.email}`]
      .filter(Boolean)
      .join('   |   ');
    if (contact) info.push(contact);
    const reg = [
      this.company.taxNumber && `Tax Reg. No.: ${this.company.taxNumber}`,
      this.company.commercialRegNumber && `C.R. No.: ${this.company.commercialRegNumber}`,
    ]
      .filter(Boolean)
      .join('   |   ');
    if (reg) info.push(reg);
    if (this.company.additionalInfo) info.push(this.company.additionalInfo);
    for (const line of info) {
      y = this.text(line, bx, y, 290, { size: 8.5, color: MUTED, align: 'right', lineHeight: 1.45 });
    }

    y = Math.max(top + logoH, y) + 16;
    this.pdf.setDrawColor(...LINE);
    this.pdf.setLineWidth(0.8);
    this.pdf.line(M, y, PAGE_W - M, y);

    // Title + meta
    y += 18;
    const titleSize = this.header.titleEn.length > 12 ? 19 : 24;
    this.label(this.header.titleEn, M, y, { size: titleSize, bold: true, color: NAVY });
    this.pdf.setFillColor(...BLUE);
    this.pdf.rect(M, y + titleSize * 1.25 + 4, 42, 3, 'F');

    const rows = this.header.metaRows;
    const lx = PAGE_W - M - 230;
    let my = y + 1;
    for (const [k, v] of rows) {
      this.label(k, lx, my, { size: 8.5, color: MUTED });
      my = this.text(v, lx + 80, my - 1, 150, { size: 10, bold: true, color: NAVY, align: 'right' }) + 3;
    }
    return Math.max(y + titleSize * 1.25 + 7, my);
  }

  protected compactHeader(): void {
    this.brandBar();
    const h = this.drawLogo(M, 20, 60, 36);
    this.label(`${this.header.titleEn}  ·  ${this.header.reference}`, PAGE_W - M, 30, {
      size: 10,
      bold: true,
      color: NAVY,
      align: 'right',
    });
    const lineY = Math.max(20 + h, 48) + 8;
    this.pdf.setDrawColor(...LINE);
    this.pdf.setLineWidth(0.8);
    this.pdf.line(M, lineY, PAGE_W - M, lineY);
  }

  protected newPage(): number {
    this.pdf.addPage();
    this.compactHeader();
    return CONT_TOP;
  }

  protected ensure(y: number, needed: number): number {
    return y + needed > PAGE_H - BOTTOM ? this.newPage() : y;
  }

  // ---------- blocks ----------

  /** Heading + flowing paragraph that may continue across pages. */
  section(title: string, body: string, y: number): number {
    const o: TextOpts = { size: 9.5, color: INK, lineHeight: 1.5 };
    const lines = this.lines(body, W, o);
    const lh = this.lineH(o);
    y = this.ensure(y, 22 + lh * Math.min(lines.length, 3));
    this.pdf.setFillColor(...BLUE);
    this.pdf.rect(M, y + 1, 3, 12, 'F');
    this.label(title, M + 9, y, { size: 10.5, bold: true, color: NAVY });
    y += 20;
    for (const line of lines) {
      if (y + lh > PAGE_H - BOTTOM) y = this.newPage();
      this.setText(o);
      const rtl = line.direction === 'rtl';
      this.pdf.text(line.text, rtl ? PAGE_W - M : M, y, { align: rtl ? 'right' : 'left', baseline: 'top' });
      y += lh;
    }
    return y;
  }

  /** `withCustomer` adds the "Customer Acceptance" block (quotations). */
  signatures(y: number, withCustomer = false): void {
    const sig = this.company.signature;
    const blocks: ('auth' | 'stamp' | 'customer')[] = ['auth'];
    if (sig?.showCompanyStamp) blocks.push('stamp');
    if (withCustomer && sig?.showCustomerSignature) blocks.push('customer');
    const showName = !!sig?.showSignatoryName && !!(sig.signatoryName || sig.signatoryTitle);
    const height = 100 + (showName ? 24 : 0);
    y = this.ensure(y, height);

    const gap = 24;
    const bw = (W - gap * (blocks.length - 1)) / blocks.length;
    blocks.forEach((kind, i) => {
      const x = M + i * (bw + gap);
      if (kind === 'stamp') {
        this.label('Company Stamp', x, y, { size: 9.5, bold: true, color: NAVY });
        this.pdf.setDrawColor(...LINE);
        this.pdf.setLineWidth(1);
        this.pdf.setLineDashPattern([3, 3], 0);
        this.pdf.roundedRect(x, y + 20, Math.min(bw, 150), 66, 6, 6, 'S');
        this.pdf.setLineDashPattern([], 0);
        return;
      }
      const title = kind === 'auth' ? 'Authorized Signature' : 'Customer Acceptance';
      this.label(title, x, y, { size: 9.5, bold: true, color: NAVY });
      this.pdf.setDrawColor(150, 162, 178);
      this.pdf.setLineWidth(0.8);
      this.pdf.line(x, y + 66, x + bw, y + 66);
      if (kind === 'auth') {
        this.label('Signature & Date', x, y + 71, { size: 8, color: MUTED });
        if (showName) {
          let ny = y + 86;
          if (sig.signatoryName) ny = this.text(sig.signatoryName, x, ny, bw, { size: 9.5, bold: true, color: NAVY, align: 'left' });
          if (sig.signatoryTitle) this.text(sig.signatoryTitle, x, ny, bw, { size: 8.5, color: MUTED, align: 'left' });
        }
      } else {
        this.label('Name, Signature & Date', x, y + 71, { size: 8, color: MUTED });
      }
    });
  }

  footers(): void {
    const total = this.pdf.getNumberOfPages();
    const left = [this.company.nameEn, this.company.phone, this.company.email].filter(Boolean).join('   ·   ');
    for (let p = 1; p <= total; p++) {
      this.pdf.setPage(p);
      const fy = PAGE_H - 40;
      this.pdf.setDrawColor(...LINE);
      this.pdf.setLineWidth(0.6);
      this.pdf.line(M, fy, PAGE_W - M, fy);
      this.label(left, M, fy + 9, { size: 7.5, color: MUTED });
      this.label(`${this.header.reference}   ·   Page ${p} of ${total}`, PAGE_W - M, fy + 9, {
        size: 7.5,
        bold: true,
        color: NAVY,
        align: 'right',
      });
    }
  }
}

/** Quotation / invoice / measurement statement. */
export class DocumentLayout extends PdfLayout {
  private readonly meta;

  constructor(
    pdf: jsPDF,
    private readonly doc: AppDocument,
  ) {
    const meta = DOCUMENT_TYPES[doc.type];
    const metaRows: [string, string][] = [
      [meta.numberLabelEn, doc.number],
      ['Date', formatDateEn(doc.date)],
    ];
    if (doc.type === 'quotation' && doc.validity) metaRows.push(['Validity', doc.validity]);
    super(pdf, doc.companySnapshot, { titleEn: meta.titleEn, reference: doc.number, metaRows });
    this.meta = meta;
  }

  partyBoxes(y: number): number {
    const gap = 12;
    const bw = (W - gap) / 2;
    const pad = 12;
    const inner = bw - pad * 2;
    const customer: [string, string][] = [
      ['Customer Name', this.doc.customer.name || '—'],
      ['Phone', this.doc.customer.phone || '—'],
    ];
    const project: [string, string][] = [
      ['Project Name', this.doc.project.name || '—'],
      ['Project Address', this.doc.project.address || '—'],
    ];
    const blockH = (fields: [string, string][]) =>
      22 + fields.reduce((s, [, v]) => s + 13 + this.measure(v, inner, { size: 10.5, bold: true }) + 6, 0);
    const h = Math.max(blockH(customer), blockH(project)) + pad - 4;

    const draw = (x: number, title: string, fields: [string, string][]) => {
      this.pdf.setFillColor(...LIGHT);
      this.pdf.roundedRect(x, y, bw, h, 5, 5, 'F');
      this.pdf.setFillColor(...BLUE);
      this.pdf.rect(x, y + 10, 3, 14, 'F');
      this.label(title, x + pad, y + 11, { size: 8.5, bold: true, color: BLUE });
      let fy = y + 32;
      for (const [k, v] of fields) {
        this.label(k, x + pad, fy, { size: 8, color: MUTED });
        fy = this.text(v, x + pad, fy + 12, inner, { size: 10.5, bold: true, color: NAVY, align: 'auto' }) + 6;
      }
    };
    draw(M, 'BILL TO', customer);
    draw(M + bw + gap, 'PROJECT', project);
    return y + h;
  }

  /**
   * Items table laid out right-to-left to match how the owner reads it:
   * # on the far right, then Description, Qty (m), Unit Price, and the amount column on the far left.
   * jsPDF-AutoTable draws columns left → right, so columns are defined in visual order.
   */
  itemsTable(startY: number): number {
    const measured = this.meta.measured;
    const pad = 7;
    // Visual order, left → right.
    const head = measured
      ? ['Total (EGP)', 'Unit Price (EGP)', 'Qty (m)', 'Description', '#']
      : ['Price (EGP)', 'Description', '#'];
    const widths = measured ? [100, 92, 68, 0, 30] : [130, 0, 30];
    const descCol = head.indexOf('Description');
    const numCol = head.length - 1;
    widths[descCol] = W - widths.reduce((s, v) => s + v, 0);
    const descWidth = widths[descCol] - pad * 2 - 2;

    const body: RowInput[] = this.doc.items.map((item, i) => {
      const desc = this.lines(item.description || '—', descWidth, { size: 9.5 })
        .map((l) => l.text)
        .join('\n');
      if (this.doc.type === 'quotation') {
        const it = this.doc.items[i];
        return [formatMoney(it.price), desc, String(i + 1)];
      }
      const it = this.doc.items[i];
      return [formatMoney(it.total), formatMoney(it.unitPrice), formatQuantity(it.quantity), desc, String(i + 1)];
    });

    const halign = (col: number) => (col === numCol ? 'center' : col === descCol ? 'right' : 'left');
    const columnStyles: Record<number, object> = {};
    widths.forEach((w, i) => (columnStyles[i] = { cellWidth: w, halign: halign(i) }));

    autoTable(this.pdf, {
      startY,
      head: [head],
      body,
      theme: 'plain',
      showHead: 'everyPage',
      rowPageBreak: 'avoid',
      margin: { left: M, right: M, top: CONT_TOP, bottom: BOTTOM },
      tableWidth: W,
      styles: {
        font: FONT,
        fontStyle: 'normal',
        fontSize: 9.5,
        textColor: INK,
        cellPadding: { top: 7, bottom: 7, left: pad, right: pad },
        lineColor: LINE,
        lineWidth: { bottom: 0.6, top: 0, left: 0, right: 0 },
        valign: 'middle',
        overflow: 'linebreak',
      },
      headStyles: {
        fillColor: NAVY,
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 9,
        lineWidth: 0,
        cellPadding: { top: 8, bottom: 8, left: pad, right: pad },
      },
      alternateRowStyles: { fillColor: [249, 250, 252] },
      columnStyles,
      didParseCell: (data: CellHookData) => {
        data.cell.styles.halign = halign(data.column.index);
        if (data.section === 'body' && data.column.index === 0) {
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.textColor = NAVY;
        }
      },
      didDrawPage: () => {
        if (this.pdf.getCurrentPageInfo().pageNumber > 1) this.compactHeader();
      },
    });
    return (this.pdf as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  }

  totals(y: number): number {
    y = this.ensure(y, 70);
    // Sits on the left, under the amount column.
    const bw = 250;
    const x = M;
    this.label('Number of Items', x + 12, y, { size: 8.5, color: MUTED });
    this.label(String(this.doc.items.length), x + bw - 12, y, { size: 9, bold: true, color: NAVY, align: 'right' });
    y += 18;
    this.pdf.setFillColor(...NAVY);
    this.pdf.roundedRect(x, y, bw, 34, 5, 5, 'F');
    this.label('GRAND TOTAL', x + 12, y + 11, { size: 10, bold: true, color: [255, 255, 255] });
    this.label(`EGP ${formatMoney(this.doc.grandTotal)}`, x + bw - 12, y + 9, {
      size: 13,
      bold: true,
      color: [255, 255, 255],
      align: 'right',
    });
    return y + 34;
  }
}

/** "1,250" for whole amounts, "1,250.50" otherwise — keeps the 7 day columns narrow. */
function compactMoney(value: number): string {
  return Number.isInteger(value) ? Math.round(value).toLocaleString('en-US') : formatMoney(value);
}

/** Weekly payments report for one project. Tables run right-to-left like the other documents. */
export class WorkerReportLayout extends PdfLayout {
  private readonly total: number;

  constructor(
    pdf: jsPDF,
    private readonly input: WorkerReportInput,
  ) {
    const from = input.dates[0];
    const to = input.dates[input.dates.length - 1];
    super(pdf, input.company, {
      titleEn: 'WEEKLY PAYMENTS REPORT',
      reference: `Week ${dayMonth(from)} – ${dayMonth(to)}`,
      metaRows: [
        ['Period', `${formatDateEn(from)} – ${formatDateEn(to)}`],
        ['Issued', formatDateEn(todayIso())],
      ],
    });
    this.total = input.summaries.reduce((sum, s) => sum + s.total, 0);
  }

  projectBoxes(y: number): number {
    const gap = 12;
    const bw = (W - gap) / 2;
    const pad = 12;
    const inner = bw - pad * 2;
    const p = this.input.project;
    const paid = this.input.summaries.filter((s) => s.total > 0).length;
    const left: [string, string][] = [
      ['Project Name', p.name],
      ['Location', p.location || '—'],
    ];
    const right: [string, string][] = [
      ['Workers Paid', `${paid} of ${this.input.summaries.length}`],
      ['Total Paid', `EGP ${formatMoney(this.total)}`],
    ];
    const blockH = (fields: [string, string][]) =>
      22 + fields.reduce((s, [, v]) => s + 13 + this.measure(v, inner, { size: 10.5, bold: true }) + 6, 0);
    const h = Math.max(blockH(left), blockH(right)) + pad - 4;
    const draw = (x: number, title: string, fields: [string, string][]) => {
      this.pdf.setFillColor(...LIGHT);
      this.pdf.roundedRect(x, y, bw, h, 5, 5, 'F');
      this.pdf.setFillColor(...BLUE);
      this.pdf.rect(x, y + 10, 3, 14, 'F');
      this.label(title, x + pad, y + 11, { size: 8.5, bold: true, color: BLUE });
      let fy = y + 32;
      for (const [k, v] of fields) {
        this.label(k, x + pad, fy, { size: 8, color: MUTED });
        fy = this.text(v, x + pad, fy + 12, inner, { size: 10.5, bold: true, color: NAVY, align: 'auto' }) + 6;
      }
    };
    draw(M, 'PROJECT', left);
    draw(M + bw + gap, 'SUMMARY', right);
    return y + h;
  }

  /** Worker × day matrix. Visual order left → right: Total, Fri … Sat, Worker, #. */
  summaryTable(startY: number): number {
    const dates = [...this.input.dates].reverse();
    const pad = 4;
    const dayW = 44;
    const widths = [74, ...dates.map(() => dayW), 0, 22];
    const nameCol = widths.length - 2;
    widths[nameCol] = W - widths.reduce((s, v) => s + v, 0);
    const nameWidth = widths[nameCol] - pad * 2 - 2;

    const head = ['Total (EGP)', ...dates.map((d) => `${dayNameEn(d)}\n${dayMonth(d)}`), 'Worker Name', '#'];
    const body: RowInput[] = this.input.summaries.map((s, i) => {
      const perDay = [...s.perDay].reverse();
      const name = this.lines(s.worker.name, nameWidth, { size: 9 }).map((l) => l.text).join('\n');
      return [formatMoney(s.total), ...perDay.map((v) => (v ? compactMoney(v) : '–')), name, String(i + 1)];
    });
    const dayTotals = dates.map((_, di) =>
      this.input.summaries.reduce((sum, s) => sum + [...s.perDay].reverse()[di], 0),
    );
    const foot: RowInput[] = [[formatMoney(this.total), ...dayTotals.map((v) => (v ? compactMoney(v) : '–')), 'Day Total', '']];

    const halign = (col: number) => (col === widths.length - 1 ? 'center' : col === nameCol ? 'right' : 'center');
    const columnStyles: Record<number, object> = {};
    widths.forEach((w, i) => (columnStyles[i] = { cellWidth: w, halign: halign(i) }));

    autoTable(this.pdf, {
      startY,
      head: [head],
      body: body.length ? body : [['', ...dates.map(() => ''), 'No workers', '']],
      foot,
      theme: 'plain',
      showHead: 'everyPage',
      showFoot: 'lastPage',
      rowPageBreak: 'avoid',
      margin: { left: M, right: M, top: CONT_TOP, bottom: BOTTOM },
      tableWidth: W,
      styles: {
        font: FONT,
        fontStyle: 'normal',
        fontSize: 8.5,
        textColor: INK,
        cellPadding: { top: 6, bottom: 6, left: pad, right: pad },
        lineColor: LINE,
        lineWidth: { bottom: 0.6, top: 0, left: 0, right: 0 },
        valign: 'middle',
        overflow: 'linebreak',
      },
      headStyles: { fillColor: NAVY, textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8, lineWidth: 0 },
      footStyles: { fillColor: LIGHT, textColor: NAVY, fontStyle: 'bold', fontSize: 8.5, lineWidth: 0 },
      alternateRowStyles: { fillColor: [249, 250, 252] },
      columnStyles,
      didParseCell: (data: CellHookData) => {
        data.cell.styles.halign = halign(data.column.index);
        if (data.section === 'body' && data.column.index === 0) {
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.textColor = NAVY;
        }
        if (data.section === 'body' && data.column.index === nameCol) data.cell.styles.fontStyle = 'bold';
        if (data.section === 'body' && data.cell.raw === '–') data.cell.styles.textColor = [190, 198, 210];
      },
      didDrawPage: () => {
        if (this.pdf.getCurrentPageInfo().pageNumber > 1) this.compactHeader();
      },
    });
    return (this.pdf as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  }

  totalBand(y: number): number {
    y = this.ensure(y, 40);
    const bw = 280;
    this.pdf.setFillColor(...NAVY);
    this.pdf.roundedRect(M, y, bw, 34, 5, 5, 'F');
    this.label('TOTAL PAID THIS WEEK', M + 12, y + 11, { size: 10, bold: true, color: [255, 255, 255] });
    this.label(`EGP ${formatMoney(this.total)}`, M + bw - 12, y + 9, { size: 13, bold: true, color: [255, 255, 255], align: 'right' });
    return y + 34;
  }

  /** Every payment in date order. Visual order left → right: Amount, Note, Date, Worker, #. */
  detailsTable(y: number): number {
    const rows = this.input.summaries
      .flatMap((s) => s.payments.map((p) => ({ p, name: s.worker.name })))
      .sort((a, b) => a.p.date.localeCompare(b.p.date) || a.p.createdAt.localeCompare(b.p.createdAt));
    if (!rows.length) return y;
    y = this.ensure(y, 70);
    this.pdf.setFillColor(...BLUE);
    this.pdf.rect(M, y + 1, 3, 12, 'F');
    this.label('Payment Details', M + 9, y, { size: 10.5, bold: true, color: NAVY });

    const pad = 6;
    const widths = [86, 0, 96, 124, 24];
    widths[1] = W - widths.reduce((s, v) => s + v, 0);
    const wrap = (text: string, col: number) =>
      this.lines(text || '—', widths[col] - pad * 2 - 2, { size: 8.5 }).map((l) => l.text).join('\n');
    const body: RowInput[] = rows.map(({ p, name }, i) => [
      formatMoney(p.amount),
      wrap(p.note, 1),
      `${dayNameEn(p.date)} ${formatDateEn(p.date)}`,
      wrap(name, 3),
      String(i + 1),
    ]);
    const halign = (col: number) => (col === 4 ? 'center' : col === 0 ? 'left' : col === 2 ? 'center' : 'right');
    const columnStyles: Record<number, object> = {};
    widths.forEach((w, i) => (columnStyles[i] = { cellWidth: w, halign: halign(i) }));

    autoTable(this.pdf, {
      startY: y + 20,
      head: [['Amount (EGP)', 'Note', 'Date', 'Worker Name', '#']],
      body,
      theme: 'plain',
      showHead: 'everyPage',
      rowPageBreak: 'avoid',
      margin: { left: M, right: M, top: CONT_TOP, bottom: BOTTOM },
      tableWidth: W,
      styles: {
        font: FONT,
        fontStyle: 'normal',
        fontSize: 8.5,
        textColor: INK,
        cellPadding: { top: 5, bottom: 5, left: pad, right: pad },
        lineColor: LINE,
        lineWidth: { bottom: 0.6, top: 0, left: 0, right: 0 },
        valign: 'middle',
        overflow: 'linebreak',
      },
      headStyles: { fillColor: NAVY, textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8, lineWidth: 0 },
      alternateRowStyles: { fillColor: [249, 250, 252] },
      columnStyles,
      didParseCell: (data: CellHookData) => {
        data.cell.styles.halign = halign(data.column.index);
        if (data.section === 'body' && data.column.index === 0) {
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.textColor = NAVY;
        }
      },
      didDrawPage: () => {
        if (this.pdf.getCurrentPageInfo().pageNumber > 1) this.compactHeader();
      },
    });
    return (this.pdf as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  }
}
