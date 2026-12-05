-- Add cloud-persistent binary fallback column for Media when BLOB_READ_WRITE_TOKEN is unset
ALTER TABLE "media" ADD COLUMN IF NOT EXISTS "data" BYTEA;
