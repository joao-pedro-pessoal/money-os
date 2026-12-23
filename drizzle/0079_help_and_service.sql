CREATE TABLE "feedback_messages" (
	"user_id" text DEFAULT current_setting('app.user_id') NOT NULL,
	"id" text PRIMARY KEY NOT NULL,
	"topic" text NOT NULL,
	"message" text NOT NULL,
	"device" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "feedback_messages" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "service_events" (
	"user_id" text DEFAULT current_setting('app.user_id') NOT NULL,
	"kind" text NOT NULL,
	"area" text NOT NULL,
	"hour" timestamp with time zone NOT NULL,
	"count" integer DEFAULT 1 NOT NULL,
	"last_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "service_events_user_id_kind_area_hour_pk" PRIMARY KEY("user_id","kind","area","hour")
);
--> statement-breakpoint
ALTER TABLE "service_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "feedback_messages" ADD CONSTRAINT "feedback_messages_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_events" ADD CONSTRAINT "service_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "feedback_messages_user_id" ON "feedback_messages" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "feedback_messages_created_idx" ON "feedback_messages" USING btree ("created_at");--> statement-breakpoint
CREATE POLICY "own_rows" ON "feedback_messages" AS PERMISSIVE FOR ALL TO public USING ("feedback_messages"."user_id" = current_setting('app.user_id', true)) WITH CHECK ("feedback_messages"."user_id" = current_setting('app.user_id', true));--> statement-breakpoint
CREATE POLICY "reader" ON "feedback_messages" AS PERMISSIVE FOR SELECT TO public USING (current_setting('app.user_id', true) = 'owner' and current_setting('app.reads_feedback', true) = 'on');--> statement-breakpoint
CREATE POLICY "own_rows" ON "service_events" AS PERMISSIVE FOR ALL TO public USING ("service_events"."user_id" = current_setting('app.user_id', true)) WITH CHECK ("service_events"."user_id" = current_setting('app.user_id', true));