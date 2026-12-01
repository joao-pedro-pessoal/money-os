CREATE TABLE "bill_payments" (
	"user_id" text DEFAULT current_setting('app.user_id') NOT NULL,
	"charge_id" text NOT NULL,
	"transaction_id" text PRIMARY KEY NOT NULL
);
--> statement-breakpoint
ALTER TABLE "bill_payments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "subscription_charges" ADD COLUMN "bill_amount" numeric(18, 2);--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "is_bill" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "occurrences" integer;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "ends_on" text;--> statement-breakpoint
ALTER TABLE "bill_payments" ADD CONSTRAINT "bill_payments_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bill_payments" ADD CONSTRAINT "bill_payments_charge_id_subscription_charges_id_fk" FOREIGN KEY ("charge_id") REFERENCES "public"."subscription_charges"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bill_payments" ADD CONSTRAINT "bill_payments_transaction_id_transactions_id_fk" FOREIGN KEY ("transaction_id") REFERENCES "public"."transactions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bill_payments_charge_idx" ON "bill_payments" USING btree ("charge_id");--> statement-breakpoint
CREATE POLICY "own_rows" ON "bill_payments" AS PERMISSIVE FOR ALL TO public USING ("bill_payments"."user_id" = current_setting('app.user_id', true)) WITH CHECK ("bill_payments"."user_id" = current_setting('app.user_id', true));