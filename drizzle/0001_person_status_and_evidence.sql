CREATE TABLE "requirement_assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"requirement_id" uuid NOT NULL,
	"person_id" uuid,
	"status" "requirement_status" DEFAULT 'none' NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "alerts" ADD COLUMN "evidence" jsonb;--> statement-breakpoint
ALTER TABLE "monitor_snapshots" ADD COLUMN "method" text;--> statement-breakpoint
ALTER TABLE "requirement_assignments" ADD CONSTRAINT "requirement_assignments_requirement_id_requirements_id_fk" FOREIGN KEY ("requirement_id") REFERENCES "public"."requirements"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirement_assignments" ADD CONSTRAINT "requirement_assignments_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "assignments_requirement_idx" ON "requirement_assignments" USING btree ("requirement_id");--> statement-breakpoint
CREATE UNIQUE INDEX "assignments_person_key" ON "requirement_assignments" USING btree ("requirement_id","person_id") WHERE "requirement_assignments"."person_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "assignments_unassigned_key" ON "requirement_assignments" USING btree ("requirement_id") WHERE "requirement_assignments"."person_id" is null;--> statement-breakpoint
INSERT INTO "requirement_assignments" ("requirement_id", "person_id", "status")
SELECT DISTINCT e."requirement_id", e."person_id", r."status"
FROM "enrollments" e
JOIN "requirements" r ON r."id" = e."requirement_id"
WHERE e."person_id" IS NOT NULL;--> statement-breakpoint
INSERT INTO "requirement_assignments" ("requirement_id", "person_id", "status")
SELECT r."id", NULL, r."status"
FROM "requirements" r
WHERE NOT EXISTS (
  SELECT 1 FROM "requirement_assignments" a WHERE a."requirement_id" = r."id"
);--> statement-breakpoint
ALTER TABLE "requirements" DROP COLUMN "status";