-- Invoice retention: archive markers, no deletion for 7 years, final XML is immutable.
-- حفظ الفواتير: علامات الأرشفة، ومنع الحذف 7 سنوات، وتثبيت ملف XML بعد اعتماده.
ALTER TABLE "invoices" ADD COLUMN "archivedAt" TIMESTAMP(3), ADD COLUMN "archiveKey" TEXT;
CREATE INDEX "invoices_unarchived_idx" ON "invoices" ("issuedAt") WHERE "archivedAt" IS NULL AND status IN ('CLEARED', 'REPORTED');

CREATE OR REPLACE FUNCTION invoices_retention_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."issuedAt" > now() - interval '7 years' THEN
      RAISE EXCEPTION 'invoice % must be kept until %', OLD.number, (OLD."issuedAt" + interval '7 years')::date
        USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.status IN ('CLEARED', 'REPORTED') AND NEW.xml IS DISTINCT FROM OLD.xml THEN
    RAISE EXCEPTION 'invoice % is final; its XML cannot change', OLD.number USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER invoices_retention_guard BEFORE DELETE OR UPDATE OF xml ON "invoices"
  FOR EACH ROW EXECUTE FUNCTION invoices_retention_guard();
