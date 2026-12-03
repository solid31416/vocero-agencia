ALTER TABLE "agent_profile" ADD COLUMN "reactivate_after_minutes" integer;--> statement-breakpoint
-- Barbería (2026-12-03): el ajuste de horas pasa a minutos, igual para todos.
UPDATE "agent_profile" SET "reactivate_after_minutes" = "reactivate_after_hours" * 60 WHERE "reactivate_after_hours" IS NOT NULL;
