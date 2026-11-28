CREATE TABLE "barbero" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"weekly_hours" jsonb,
	"active" boolean DEFAULT true NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "servicio" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"price_cents" integer DEFAULT 0 NOT NULL,
	"duration_minutes" integer DEFAULT 30 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
DROP INDEX "booking_org_active_slot_uq";--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "barbero_id" text;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "servicio_id" text;--> statement-breakpoint
ALTER TABLE "offered_slot" ADD COLUMN "barbero_id" text;--> statement-breakpoint
ALTER TABLE "barbero" ADD CONSTRAINT "barbero_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "servicio" ADD CONSTRAINT "servicio_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "barbero_org_idx" ON "barbero" USING btree ("organization_id","position");--> statement-breakpoint
CREATE INDEX "servicio_org_idx" ON "servicio" USING btree ("organization_id","position");--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_barbero_id_barbero_id_fk" FOREIGN KEY ("barbero_id") REFERENCES "public"."barbero"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_servicio_id_servicio_id_fk" FOREIGN KEY ("servicio_id") REFERENCES "public"."servicio"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "booking_org_active_slot_uq" ON "booking" USING btree ("organization_id",coalesce("barbero_id", ''),"scheduled_at") WHERE "booking"."status" in ('agendada','realizada') and "booking"."is_test" = false;