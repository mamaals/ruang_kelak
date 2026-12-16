-- CreateEnum
CREATE TYPE "CapsuleStatus" AS ENUM ('DRAFT', 'SEALED', 'UNLOCKED');

-- CreateTable
CREATE TABLE "capsules" (
    "id" UUID NOT NULL,
    "owner_id" UUID NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "status" "CapsuleStatus" NOT NULL DEFAULT 'DRAFT',
    "scheduled_seal_at" TIMESTAMPTZ(3),
    "sealed_at" TIMESTAMPTZ(3),
    "unlocked_at" TIMESTAMPTZ(3),
    "last_seal_error" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "capsules_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "capsules_owner_id_status_updated_at_idx" ON "capsules"("owner_id", "status", "updated_at" DESC);

-- AddForeignKey
ALTER TABLE "capsules" ADD CONSTRAINT "capsules_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Validate titles even when capsules are written outside the API.
ALTER TABLE "capsules"
  ADD CONSTRAINT "capsules_title_nonempty_chk"
  CHECK (CHAR_LENGTH(BTRIM("title")) BETWEEN 1 AND 120);

-- Scan only drafts with scheduled sealing.
CREATE INDEX "capsules_scheduled_seal_due_idx"
  ON "capsules" ("scheduled_seal_at")
  WHERE "status" = 'DRAFT' AND "scheduled_seal_at" IS NOT NULL;
