-- CreateEnum
CREATE TYPE "UnlockConditionType" AS ENUM ('GROUP_AND', 'GROUP_OR', 'TIME', 'APPROVAL', 'DEPENDENCY');

-- CreateEnum
CREATE TYPE "ElectorateRule" AS ENUM ('SEAL_TIME_EDITORS', 'SEAL_TIME_RECIPIENTS', 'EXPLICIT_LIST');

-- CreateTable
CREATE TABLE "unlock_policies" (
    "id" UUID NOT NULL,
    "capsule_id" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "unlock_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "unlock_conditions" (
    "id" UUID NOT NULL,
    "policy_id" UUID NOT NULL,
    "parent_id" UUID,
    "node_type" "UnlockConditionType" NOT NULL,
    "sort_order" INTEGER NOT NULL,
    "unlock_at" TIMESTAMPTZ(3),
    "required_approvals" INTEGER,
    "electorate_rule" "ElectorateRule",
    "electorate_snapshot" JSONB,
    "dependency_capsule_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "unlock_conditions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approvals" (
    "id" UUID NOT NULL,
    "condition_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "approved_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "approvals_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "unlock_policies_capsule_id_key" ON "unlock_policies"("capsule_id");

-- CreateIndex
CREATE INDEX "unlock_conditions_policy_id_parent_id_sort_order_idx" ON "unlock_conditions"("policy_id", "parent_id", "sort_order");

-- CreateIndex
CREATE INDEX "approvals_condition_id_idx" ON "approvals"("condition_id");

-- CreateIndex
CREATE UNIQUE INDEX "approvals_condition_id_user_id_key" ON "approvals"("condition_id", "user_id");

-- AddForeignKey
ALTER TABLE "unlock_policies" ADD CONSTRAINT "unlock_policies_capsule_id_fkey" FOREIGN KEY ("capsule_id") REFERENCES "capsules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "unlock_conditions" ADD CONSTRAINT "unlock_conditions_policy_id_fkey" FOREIGN KEY ("policy_id") REFERENCES "unlock_policies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "unlock_conditions" ADD CONSTRAINT "unlock_conditions_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "unlock_conditions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "unlock_conditions" ADD CONSTRAINT "unlock_conditions_dependency_capsule_id_fkey" FOREIGN KEY ("dependency_capsule_id") REFERENCES "capsules"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_condition_id_fkey" FOREIGN KEY ("condition_id") REFERENCES "unlock_conditions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE UNIQUE INDEX "unlock_conditions_root_uq"
  ON "unlock_conditions" ("policy_id") WHERE "parent_id" IS NULL;
CREATE INDEX "unlock_conditions_time_due_idx"
  ON "unlock_conditions" ("unlock_at") WHERE "node_type" = 'TIME' AND "unlock_at" IS NOT NULL;
CREATE INDEX "unlock_conditions_dependency_idx"
  ON "unlock_conditions" ("dependency_capsule_id")
  WHERE "node_type" = 'DEPENDENCY' AND "dependency_capsule_id" IS NOT NULL;
ALTER TABLE "unlock_conditions" ADD CONSTRAINT "unlock_conditions_approvals_pos_chk"
  CHECK ("required_approvals" IS NULL OR "required_approvals" > 0);
