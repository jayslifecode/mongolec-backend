import { getAdminNotifyEmail } from '@/libs/email';
import { createLogger } from '@/utils/logger';
import {
  deleteTenantSetting,
  readTenantSetting,
  writeTenantSetting,
  type SettingsClient,
} from '@/libs/settings/tenant-setting';
import {
  APPLICATION_EMAILS_SETTING_KEY,
  DEFAULT_APPLICATION_EMAIL_SETTINGS,
  mergeEmailSettingsWithDefaults,
  validateApplicationEmailSettings,
  type ApplicationEmailSettings,
} from './email-settings';

const logger = createLogger('APPLICATION_EMAILS');

export interface StoredEmailSettings {
  settings: ApplicationEmailSettings;
  isDefault: boolean;
  updatedAt: Date | null;
}

const DEFAULTS: StoredEmailSettings = {
  settings: DEFAULT_APPLICATION_EMAIL_SETTINGS,
  isDefault: true,
  updatedAt: null,
};

export async function loadApplicationEmailSettings(
  prisma: SettingsClient,
  tenantId: string
): Promise<StoredEmailSettings> {
  const row = await readTenantSetting(prisma, APPLICATION_EMAILS_SETTING_KEY, tenantId);
  if (!row) return DEFAULTS;
  return {
    settings: mergeEmailSettingsWithDefaults(row.value),
    isDefault: false,
    updatedAt: row.updatedAt,
  };
}

/**
 * For sending: the saved settings, or the defaults when there is no tenant or the read fails, so
 * an email is never lost because the settings could not be read.
 */
export async function emailSettingsForSending(
  prisma: SettingsClient,
  tenantId: string | null | undefined
): Promise<ApplicationEmailSettings> {
  if (!tenantId) return DEFAULT_APPLICATION_EMAIL_SETTINGS;
  try {
    const stored = await loadApplicationEmailSettings(prisma, tenantId);
    if (stored.isDefault) return stored.settings;
    // Saved settings were checked on save; check again so a hand-edited row never sends a broken email.
    const { settings, errors } = validateApplicationEmailSettings(stored.settings);
    if (settings) return settings;
    logger.error('Saved application email settings are not valid; using the defaults', undefined, {
      tenantId,
      errors,
    });
    return DEFAULT_APPLICATION_EMAIL_SETTINGS;
  } catch (error: unknown) {
    logger.error(
      'Could not read the application email settings; using the defaults',
      error instanceof Error ? error : undefined
    );
    return DEFAULT_APPLICATION_EMAIL_SETTINGS;
  }
}

/** Saves already validated settings. */
export async function saveApplicationEmailSettings(
  prisma: SettingsClient,
  tenantId: string,
  settings: ApplicationEmailSettings
): Promise<StoredEmailSettings> {
  const row = await writeTenantSetting(prisma, {
    key: APPLICATION_EMAILS_SETTING_KEY,
    tenantId,
    value: settings,
    description: 'Application emails: team alert addresses and the wording of the applicant emails',
  });
  return {
    settings: mergeEmailSettingsWithDefaults(row.value),
    isDefault: false,
    updatedAt: row.updatedAt,
  };
}

export async function resetApplicationEmailSettings(
  prisma: SettingsClient,
  tenantId: string
): Promise<StoredEmailSettings> {
  await deleteTenantSetting(prisma, APPLICATION_EMAILS_SETTING_KEY, tenantId);
  return DEFAULTS;
}

/** Who gets the team alerts: the saved addresses, or the default team address. */
export function teamAlertRecipients(settings: ApplicationEmailSettings): string[] {
  return settings.alertRecipients.length > 0 ? settings.alertRecipients : [getAdminNotifyEmail()];
}
