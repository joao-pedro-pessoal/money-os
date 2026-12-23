-- The app's own login may not read drizzle's record of applied migrations, and
-- the owner's status page has to say whether any is missing. This answers with
-- one number: when the newest applied one was generated.
CREATE FUNCTION "latest_migration"() RETURNS bigint
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  RETURN (SELECT max(created_at) FROM drizzle.__drizzle_migrations);
EXCEPTION WHEN undefined_table OR invalid_schema_name THEN
  RETURN NULL;
END $$;
