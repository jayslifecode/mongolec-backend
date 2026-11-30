-- Additive: email campaigns, per-organisation opt-outs and contact-message replies.
-- Creates 4 new tables and 3 enums; the only change to existing tables is that the new tables
-- reference "users" and "contact_messages". Idempotent: safe to re-run.
-- Apply BEFORE deploying the backend that reads these tables.

DO $$ BEGIN
  CREATE TYPE "EmailAudience" AS ENUM ('NEWSLETTER', 'APPLICANTS', 'CUSTOMERS', 'CONTACTS', 'EVERYONE');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "EmailCampaignStatus" AS ENUM ('SENDING', 'SENT', 'PARTIAL', 'FAILED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "EmailRecipientStatus" AS ENUM ('PENDING', 'SENT', 'FAILED', 'SKIPPED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "email_campaigns" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT,
  "templateId" TEXT NOT NULL,
  "templateName" TEXT NOT NULL,
  "subject" TEXT NOT NULL,
  "audience" "EmailAudience" NOT NULL,
  "status" "EmailCampaignStatus" NOT NULL DEFAULT 'SENDING',
  "recipientCount" INTEGER NOT NULL DEFAULT 0,
  "sentCount" INTEGER NOT NULL DEFAULT 0,
  "failedCount" INTEGER NOT NULL DEFAULT 0,
  "skippedCount" INTEGER NOT NULL DEFAULT 0,
  "sentById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastProgressAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3),
  "errorMessage" TEXT,
  CONSTRAINT "email_campaigns_pkey" PRIMARY KEY ("id")
);

-- For databases that created the table before lastProgressAt existed.
ALTER TABLE "email_campaigns" ADD COLUMN IF NOT EXISTS "lastProgressAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE TABLE IF NOT EXISTS "email_campaign_recipients" (
  "id" TEXT NOT NULL,
  "campaignId" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "firstName" TEXT,
  "tenantId" TEXT NOT NULL,
  "status" "EmailRecipientStatus" NOT NULL DEFAULT 'PENDING',
  "resendId" TEXT,
  "error" TEXT,
  "sentAt" TIMESTAMP(3),
  CONSTRAINT "email_campaign_recipients_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "email_opt_outs" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "source" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "email_opt_outs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "contact_message_replies" (
  "id" TEXT NOT NULL,
  "messageId" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "subject" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "sentById" TEXT NOT NULL,
  "resendId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "contact_message_replies_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "email_campaigns_tenantId_createdAt_idx" ON "email_campaigns"("tenantId", "createdAt");
CREATE INDEX IF NOT EXISTS "email_campaign_recipients_campaignId_status_idx" ON "email_campaign_recipients"("campaignId", "status");
CREATE UNIQUE INDEX IF NOT EXISTS "email_opt_outs_tenantId_email_key" ON "email_opt_outs"("tenantId", "email");
CREATE INDEX IF NOT EXISTS "contact_message_replies_messageId_idx" ON "contact_message_replies"("messageId");

DO $$ BEGIN
  ALTER TABLE "email_campaigns" ADD CONSTRAINT "email_campaigns_sentById_fkey"
    FOREIGN KEY ("sentById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "email_campaign_recipients" ADD CONSTRAINT "email_campaign_recipients_campaignId_fkey"
    FOREIGN KEY ("campaignId") REFERENCES "email_campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "contact_message_replies" ADD CONSTRAINT "contact_message_replies_messageId_fkey"
    FOREIGN KEY ("messageId") REFERENCES "contact_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "contact_message_replies" ADD CONSTRAINT "contact_message_replies_sentById_fkey"
    FOREIGN KEY ("sentById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
