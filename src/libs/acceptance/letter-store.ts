import {
  mergeWithDefaults,
  DEFAULT_ACCEPTANCE_TEMPLATE,
  type AcceptanceLetterTemplate,
} from './letter-template';
import {
  deleteTenantSetting,
  readTenantSetting,
  writeTenantSetting,
  type SettingsClient,
} from '@/libs/settings/tenant-setting';

/** The tenant's acceptance letter lives in `settings` under this key; no row = the default. */
export const LETTER_SETTING_KEY = 'rfr.acceptance-letter';

export interface StoredLetterTemplate {
  template: AcceptanceLetterTemplate;
  isDefault: boolean;
  updatedAt: Date | null;
}

export async function loadLetterTemplate(
  prisma: SettingsClient,
  tenantId: string
): Promise<StoredLetterTemplate> {
  const row = await readTenantSetting(prisma, LETTER_SETTING_KEY, tenantId);
  if (!row) return { template: DEFAULT_ACCEPTANCE_TEMPLATE, isDefault: true, updatedAt: null };
  return { template: mergeWithDefaults(row.value), isDefault: false, updatedAt: row.updatedAt };
}

/** Saves an already validated template. */
export async function saveLetterTemplate(
  prisma: SettingsClient,
  tenantId: string,
  template: AcceptanceLetterTemplate
): Promise<StoredLetterTemplate> {
  const row = await writeTenantSetting(prisma, {
    key: LETTER_SETTING_KEY,
    tenantId,
    value: template,
    description: 'Rally for Rangers acceptance letter (wording and form questions)',
  });
  return { template: mergeWithDefaults(row.value), isDefault: false, updatedAt: row.updatedAt };
}

export async function resetLetterTemplate(
  prisma: SettingsClient,
  tenantId: string
): Promise<StoredLetterTemplate> {
  await deleteTenantSetting(prisma, LETTER_SETTING_KEY, tenantId);
  return { template: DEFAULT_ACCEPTANCE_TEMPLATE, isDefault: true, updatedAt: null };
}
