import { mergeWithDefaults, DEFAULT_ACCEPTANCE_TEMPLATE, type AcceptanceLetterTemplate } from './letter-template';

/** The tenant's acceptance letter lives in `settings` under this key; no row = the default. */
export const LETTER_SETTING_KEY = 'rfr.acceptance-letter';

export interface StoredLetterTemplate {
  template: AcceptanceLetterTemplate;
  isDefault: boolean;
  updatedAt: Date | null;
}

interface SettingsClient {
  setting: {
    findUnique: (args: any) => Promise<{ value: unknown; updatedAt: Date } | null>;
    upsert: (args: any) => Promise<{ value: unknown; updatedAt: Date }>;
    deleteMany: (args: any) => Promise<unknown>;
  };
}

const whereKey = (tenantId: string) => ({ key_tenantId: { key: LETTER_SETTING_KEY, tenantId } });

export async function loadLetterTemplate(prisma: SettingsClient, tenantId: string): Promise<StoredLetterTemplate> {
  const row = await prisma.setting.findUnique({ where: whereKey(tenantId) });
  if (!row) return { template: DEFAULT_ACCEPTANCE_TEMPLATE, isDefault: true, updatedAt: null };
  return { template: mergeWithDefaults(row.value), isDefault: false, updatedAt: row.updatedAt };
}

/** Saves an already validated template. */
export async function saveLetterTemplate(
  prisma: SettingsClient,
  tenantId: string,
  template: AcceptanceLetterTemplate
): Promise<StoredLetterTemplate> {
  const row = await prisma.setting.upsert({
    where: whereKey(tenantId),
    create: {
      key: LETTER_SETTING_KEY,
      tenantId,
      value: template,
      type: 'JSON',
      description: 'Rally for Rangers acceptance letter (wording and form questions)',
      isPublic: false,
    },
    update: { value: template },
  });
  return { template: mergeWithDefaults(row.value), isDefault: false, updatedAt: row.updatedAt };
}

export async function resetLetterTemplate(prisma: SettingsClient, tenantId: string): Promise<StoredLetterTemplate> {
  await prisma.setting.deleteMany({ where: { key: LETTER_SETTING_KEY, tenantId } });
  return { template: DEFAULT_ACCEPTANCE_TEMPLATE, isDefault: true, updatedAt: null };
}
