-- CreateEnum
CREATE TYPE "MembershipStatus" AS ENUM ('ACTIVE', 'LEFT', 'REMOVED');

-- CreateEnum
CREATE TYPE "RecipientStatus" AS ENUM ('ACTIVE', 'REVOKED');

-- CreateEnum
CREATE TYPE "InvitationRole" AS ENUM ('COLLABORATOR', 'RECIPIENT');

-- CreateEnum
CREATE TYPE "InvitationStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'REVOKED', 'EXPIRED');

-- CreateTable
CREATE TABLE "capsule_members" (
    "id" UUID NOT NULL,
    "capsule_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "status" "MembershipStatus" NOT NULL DEFAULT 'ACTIVE',
    "joined_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "left_at" TIMESTAMPTZ(3),
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "capsule_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "capsule_recipients" (
    "id" UUID NOT NULL,
    "capsule_id" UUID NOT NULL,
    "user_id" UUID,
    "recipient_email" VARCHAR(254) NOT NULL,
    "status" "RecipientStatus" NOT NULL DEFAULT 'ACTIVE',
    "granted_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMPTZ(3),

    CONSTRAINT "capsule_recipients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invitations" (
    "id" UUID NOT NULL,
    "capsule_id" UUID NOT NULL,
    "inviter_id" UUID NOT NULL,
    "invitee_email" VARCHAR(254) NOT NULL,
    "invitee_user_id" UUID,
    "role" "InvitationRole" NOT NULL DEFAULT 'COLLABORATOR',
    "status" "InvitationStatus" NOT NULL DEFAULT 'PENDING',
    "token_hash" VARCHAR(64) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "responded_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "invitations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "capsule_members_user_id_status_idx" ON "capsule_members"("user_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "capsule_members_capsule_id_user_id_key" ON "capsule_members"("capsule_id", "user_id");

-- CreateIndex
CREATE INDEX "capsule_recipients_user_id_status_idx" ON "capsule_recipients"("user_id", "status");

-- CreateIndex
CREATE INDEX "capsule_recipients_recipient_email_status_idx" ON "capsule_recipients"("recipient_email", "status");

-- CreateIndex
CREATE UNIQUE INDEX "capsule_recipients_capsule_id_recipient_email_key" ON "capsule_recipients"("capsule_id", "recipient_email");

-- CreateIndex
CREATE UNIQUE INDEX "invitations_token_hash_key" ON "invitations"("token_hash");

-- CreateIndex
CREATE INDEX "invitations_invitee_user_id_status_idx" ON "invitations"("invitee_user_id", "status");

-- CreateIndex
CREATE INDEX "invitations_invitee_email_status_idx" ON "invitations"("invitee_email", "status");

-- CreateIndex
CREATE INDEX "invitations_capsule_id_status_idx" ON "invitations"("capsule_id", "status");

-- AddForeignKey
ALTER TABLE "capsule_members" ADD CONSTRAINT "capsule_members_capsule_id_fkey" FOREIGN KEY ("capsule_id") REFERENCES "capsules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "capsule_members" ADD CONSTRAINT "capsule_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "capsule_recipients" ADD CONSTRAINT "capsule_recipients_capsule_id_fkey" FOREIGN KEY ("capsule_id") REFERENCES "capsules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "capsule_recipients" ADD CONSTRAINT "capsule_recipients_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "capsule_recipients" ADD CONSTRAINT "capsule_recipients_granted_by_id_fkey" FOREIGN KEY ("granted_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_capsule_id_fkey" FOREIGN KEY ("capsule_id") REFERENCES "capsules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_inviter_id_fkey" FOREIGN KEY ("inviter_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_invitee_user_id_fkey" FOREIGN KEY ("invitee_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE UNIQUE INDEX "invitations_pending_capsule_email_role_uq"
  ON "invitations" ("capsule_id", "invitee_email", "role") WHERE "status" = 'PENDING';

ALTER TABLE "capsule_recipients"
  ADD CONSTRAINT "capsule_recipients_email_lower_chk" CHECK ("recipient_email" = LOWER("recipient_email"));

ALTER TABLE "invitations"
  ADD CONSTRAINT "invitations_email_lower_chk" CHECK ("invitee_email" = LOWER("invitee_email"));
