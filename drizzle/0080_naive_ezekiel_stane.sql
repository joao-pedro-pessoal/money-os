CREATE TABLE "bank_connections" (
	"user_id" text DEFAULT current_setting('app.user_id') NOT NULL,
	"id" text PRIMARY KEY NOT NULL,
	"consent" text NOT NULL,
	"valid_until" timestamp with time zone NOT NULL,
	"institution" text NOT NULL,
	"bank_account" text NOT NULL,
	"account_id" text NOT NULL,
	"starts_on" text NOT NULL,
	"read_through" text NOT NULL,
	"waiting" integer DEFAULT 0 NOT NULL,
	"waiting_from" text,
	"last_read_at" timestamp with time zone,
	"last_attempt_at" timestamp with time zone,
	"attempt_day" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"problem" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bank_connections_bank_account" UNIQUE("user_id","bank_account"),
	CONSTRAINT "bank_connections_account" UNIQUE("user_id","account_id")
);
--> statement-breakpoint
ALTER TABLE "bank_connections" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "bank_movement_links" ADD COLUMN "ignored" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "bank_connections" ADD CONSTRAINT "bank_connections_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_connections" ADD CONSTRAINT "bank_connections_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "own_rows" ON "bank_connections" AS PERMISSIVE FOR ALL TO public USING ("bank_connections"."user_id" = current_setting('app.user_id', true)) WITH CHECK ("bank_connections"."user_id" = current_setting('app.user_id', true));