/**
 * One JSON value per tenant in the `settings` table (unique on key + tenant). Used for the
 * editable acceptance letter and the application emails; no row means "use the defaults".
 */

export interface SettingsClient {
  setting: {
    findUnique: (args: any) => Promise<{ value: unknown; updatedAt: Date } | null>;
    upsert: (args: any) => Promise<{ value: unknown; updatedAt: Date }>;
    deleteMany: (args: any) => Promise<unknown>;
  };
}

export interface StoredSetting {
  value: unknown;
  updatedAt: Date;
}

const whereKey = (key: string, tenantId: string) => ({ key_tenantId: { key, tenantId } });

export async function readTenantSetting(
  prisma: SettingsClient,
  key: string,
  tenantId: string
): Promise<StoredSetting | null> {
  return prisma.setting.findUnique({ where: whereKey(key, tenantId) });
}

export async function writeTenantSetting(
  prisma: SettingsClient,
  {
    key,
    tenantId,
    value,
    description,
  }: { key: string; tenantId: string; value: unknown; description: string }
): Promise<StoredSetting> {
  return prisma.setting.upsert({
    where: whereKey(key, tenantId),
    create: { key, tenantId, value, type: 'JSON', description, isPublic: false },
    update: { value },
  });
}

export async function deleteTenantSetting(
  prisma: SettingsClient,
  key: string,
  tenantId: string
): Promise<void> {
  await prisma.setting.deleteMany({ where: { key, tenantId } });
}
