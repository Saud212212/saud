-- TOTP two-factor authentication.
ALTER TABLE "users" ADD COLUMN "totpSecretEnc" TEXT,
                    ADD COLUMN "totpEnabledAt" TIMESTAMP(3),
                    ADD COLUMN "totpLastStep" INTEGER,
                    ADD COLUMN "recoveryCodeHashes" TEXT[] DEFAULT ARRAY[]::TEXT[];
