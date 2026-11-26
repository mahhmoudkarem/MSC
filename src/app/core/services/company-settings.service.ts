import { Injectable, inject, signal } from '@angular/core';
import { CompanySettings, CompanySnapshot } from '../models/document.models';
import { IndexedDbService } from './indexed-db.service';
import { blobToDataUrl, normalizeImageToPng } from '../../shared/utilities/file.utils';

/** The official MSC logo shipped with the app (cached by the service worker). */
export const DEFAULT_LOGO_URL = '/brand/msc-logo.png';

@Injectable({ providedIn: 'root' })
export class CompanySettingsService {
  private readonly idb = inject(IndexedDbService);

  readonly settings = signal<CompanySettings | null>(null);

  /** Loads settings, creating the first record (MSC name + official logo, no invented contact data). */
  async load(): Promise<CompanySettings> {
    const db = await this.idb.db();
    let settings = await db.get('companySettings', 'company');
    if (!settings) {
      settings = this.defaults(await this.loadDefaultLogo());
      await db.put('companySettings', settings);
    } else {
      settings = this.withDefaults(settings);
    }
    this.settings.set(settings);
    return settings;
  }

  async save(changes: Partial<Omit<CompanySettings, 'id'>>): Promise<CompanySettings> {
    const current = this.settings() ?? (await this.load());
    const next: CompanySettings = {
      ...current,
      ...changes,
      signature: { ...current.signature, ...(changes.signature ?? {}) },
      id: 'company',
      currency: 'EGP',
      updatedAt: new Date().toISOString(),
    };
    const db = await this.idb.db();
    await db.put('companySettings', next);
    this.settings.set(next);
    return next;
  }

  /** Deep copy of the current company data to freeze inside a new document. */
  snapshot(): CompanySnapshot {
    const s = this.settings();
    if (!s) throw new Error('Company settings not loaded');
    return {
      nameEn: s.nameEn,
      nameAr: s.nameAr,
      address: s.address,
      phone: s.phone,
      email: s.email,
      taxNumber: s.taxNumber,
      commercialRegNumber: s.commercialRegNumber,
      additionalInfo: s.additionalInfo,
      logo: s.logo,
      signature: { ...s.signature },
      capturedAt: new Date().toISOString(),
    };
  }

  /** Converts an uploaded file to a proportional PNG data URL. */
  async prepareLogo(file: File): Promise<string> {
    if (!/^image\/(png|jpe?g|webp|svg\+xml|gif)$/.test(file.type)) {
      throw new Error('صيغة الملف غير مدعومة. استخدم PNG أو JPG أو SVG أو WebP.');
    }
    if (file.size > 5 * 1024 * 1024) {
      throw new Error('حجم الشعار أكبر من 5 ميجابايت.');
    }
    const dataUrl = await blobToDataUrl(file);
    return normalizeImageToPng(dataUrl);
  }

  async loadDefaultLogo(): Promise<string> {
    try {
      const res = await fetch(DEFAULT_LOGO_URL);
      if (!res.ok) throw new Error(String(res.status));
      return await blobToDataUrl(await res.blob());
    } catch {
      return '';
    }
  }

  defaults(logo: string): CompanySettings {
    return {
      id: 'company',
      nameEn: 'MSC – Marble Stone for Contracting',
      nameAr: '',
      address: '',
      phone: '01221448492',
      email: 'mahhmoudkaremm8@gmail.com',
      taxNumber: '',
      commercialRegNumber: '',
      additionalInfo: '',
      logo,
      currency: 'EGP',
      defaultNotes: '',
      defaultQuotationTerms: '',
      defaultQuotationValidity: '',
      signature: {
        showSignatoryName: true,
        signatoryName: 'كارم محمود حسن',
        signatoryTitle: '',
        showCompanyStamp: true,
        showCustomerSignature: true,
      },
      updatedAt: new Date().toISOString(),
    };
  }

  /** Fills fields added in later versions so old records stay valid. */
  withDefaults(s: Partial<CompanySettings>): CompanySettings {
    const base = this.defaults(s.logo ?? '');
    return {
      ...base,
      ...s,
      signature: { ...base.signature, ...(s.signature ?? {}) },
      id: 'company',
      currency: 'EGP',
    };
  }
}
