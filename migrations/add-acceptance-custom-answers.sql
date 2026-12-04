-- Editable acceptance letter (2026-12-04): answers to the team's own questions.
-- Additive and idempotent; safe to run before or after the backend deploy.
ALTER TABLE "rally_acceptances" ADD COLUMN IF NOT EXISTS "customAnswers" JSONB;
