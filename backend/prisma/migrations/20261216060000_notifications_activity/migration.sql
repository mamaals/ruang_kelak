-- CreateEnum
CREATE TYPE "ActivityActorType" AS ENUM ('USER', 'SYSTEM');

-- CreateEnum
CREATE TYPE "ActivityAction" AS ENUM ('CAPSULE_CREATED', 'CAPSULE_RENAMED', 'BLOCK_CREATED', 'BLOCK_UPDATED', 'BLOCK_REORDERED', 'BLOCK_DELETED', 'INVITATION_SENT', 'INVITATION_REVOKED', 'INVITATION_ACCEPTED', 'INVITATION_DECLINED', 'MEMBER_REMOVED', 'MEMBER_LEFT', 'RECIPIENT_GRANTED', 'RECIPIENT_REVOKED', 'SETTINGS_UPDATED', 'CAPSULE_SEALED', 'APPROVAL_RECORDED', 'CAPSULE_UNLOCKED');

-- CreateEnum
CREATE TYPE "NotificationEventType" AS ENUM ('INVITATION_SENT', 'CAPSULE_SEALED', 'CAPSULE_UNLOCKED');

-- CreateEnum
CREATE TYPE "NotificationStatus" AS ENUM ('PENDING', 'PROCESSING', 'SENT', 'FAILED', 'DEAD');

-- CreateTable
CREATE TABLE "activity_logs" (
    "id" UUID NOT NULL,
    "capsule_id" UUID NOT NULL,
    "actor_type" "ActivityActorType" NOT NULL,
    "actor_user_id" UUID,
    "action" "ActivityAction" NOT NULL,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "activity_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "capsule_id" UUID,
    "recipient_user_id" UUID,
    "recipient_email" VARCHAR(254) NOT NULL,
    "event_type" "NotificationEventType" NOT NULL,
    "idempotency_key" VARCHAR(255) NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "NotificationStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "max_attempts" INTEGER NOT NULL DEFAULT 5,
    "next_retry_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_error" TEXT,
    "sent_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "activity_logs_capsule_id_created_at_id_idx" ON "activity_logs"("capsule_id", "created_at" DESC, "id" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "notifications_idempotency_key_key" ON "notifications"("idempotency_key");

-- CreateIndex
CREATE INDEX "notifications_capsule_id_idx" ON "notifications"("capsule_id");

-- AddForeignKey
ALTER TABLE "activity_logs" ADD CONSTRAINT "activity_logs_capsule_id_fkey" FOREIGN KEY ("capsule_id") REFERENCES "capsules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_logs" ADD CONSTRAINT "activity_logs_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_capsule_id_fkey" FOREIGN KEY ("capsule_id") REFERENCES "capsules"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_recipient_user_id_fkey" FOREIGN KEY ("recipient_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "notifications_due_idx"
  ON "notifications" ("next_retry_at") WHERE "status" IN ('PENDING', 'FAILED');
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_email_lower_chk"
  CHECK ("recipient_email" = LOWER("recipient_email"));
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_attempts_chk"
  CHECK ("attempts" >= 0 AND "max_attempts" >= 1);
ALTER TABLE "activity_logs" ADD CONSTRAINT "activity_logs_actor_chk"
  CHECK (("actor_type" = 'USER' AND "actor_user_id" IS NOT NULL)
      OR ("actor_type" = 'SYSTEM' AND "actor_user_id" IS NULL));
