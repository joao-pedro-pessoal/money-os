CREATE TABLE "bank_sealed" (
	"user_id" text DEFAULT current_setting('app.user_id') NOT NULL,
	"id" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"state" text,
	"sealed" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "bank_sealed" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "bank_sealed" ADD CONSTRAINT "bank_sealed_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bank_sealed_owner" ON "bank_sealed" USING btree ("user_id","kind");--> statement-breakpoint
CREATE POLICY "own_rows" ON "bank_sealed" AS PERMISSIVE FOR ALL TO public USING ("bank_sealed"."user_id" = current_setting('app.user_id', true)) WITH CHECK ("bank_sealed"."user_id" = current_setting('app.user_id', true));