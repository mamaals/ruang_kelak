BEGIN;

-- CreateEnum
CREATE TYPE "BlockType" AS ENUM ('TEXT', 'IMAGE', 'AUDIO', 'VIDEO');

-- CreateEnum
CREATE TYPE "MediaType" AS ENUM ('IMAGE', 'AUDIO', 'VIDEO');

-- CreateEnum
CREATE TYPE "MediaAssetStatus" AS ENUM ('UPLOADED', 'ATTACHED', 'ORPHANED', 'DELETED');

-- CreateTable
CREATE TABLE "media_assets" (
    "id" UUID NOT NULL,
    "capsule_id" UUID,
    "uploader_id" UUID NOT NULL,
    "media_type" "MediaType" NOT NULL,
    "storage_key" VARCHAR(255) NOT NULL,
    "original_filename" VARCHAR(255) NOT NULL,
    "mime_type" VARCHAR(127) NOT NULL,
    "size_bytes" BIGINT NOT NULL,
    "status" "MediaAssetStatus" NOT NULL DEFAULT 'UPLOADED',
    "orphaned_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "media_assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "memory_blocks" (
    "id" UUID NOT NULL,
    "capsule_id" UUID NOT NULL,
    "creator_id" UUID NOT NULL,
    "type" "BlockType" NOT NULL,
    "position" INTEGER NOT NULL,
    "text_content" TEXT,
    "caption" VARCHAR(500),
    "media_asset_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "memory_blocks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "media_assets_storage_key_key" ON "media_assets"("storage_key");

-- CreateIndex
CREATE INDEX "media_assets_capsule_id_status_idx" ON "media_assets"("capsule_id", "status");

-- CreateIndex
CREATE INDEX "media_assets_status_orphaned_at_idx" ON "media_assets"("status", "orphaned_at");

-- CreateIndex
CREATE UNIQUE INDEX "memory_blocks_media_asset_id_key" ON "memory_blocks"("media_asset_id");

-- CreateIndex
CREATE INDEX "memory_blocks_capsule_id_position_idx" ON "memory_blocks"("capsule_id", "position");

-- AddForeignKey
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_capsule_id_fkey" FOREIGN KEY ("capsule_id") REFERENCES "capsules"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_uploader_id_fkey" FOREIGN KEY ("uploader_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "memory_blocks" ADD CONSTRAINT "memory_blocks_capsule_id_fkey" FOREIGN KEY ("capsule_id") REFERENCES "capsules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "memory_blocks" ADD CONSTRAINT "memory_blocks_creator_id_fkey" FOREIGN KEY ("creator_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "memory_blocks" ADD CONSTRAINT "memory_blocks_media_asset_id_fkey" FOREIGN KEY ("media_asset_id") REFERENCES "media_assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "memory_blocks"
  ADD CONSTRAINT "memory_blocks_capsule_position_uq"
  UNIQUE ("capsule_id", "position") DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE "memory_blocks"
  ADD CONSTRAINT "memory_blocks_position_nonneg_chk" CHECK ("position" >= 0),
  ADD CONSTRAINT "memory_blocks_payload_type_chk" CHECK (
    ("type" = 'TEXT' AND "media_asset_id" IS NULL) OR
    ("type" <> 'TEXT' AND "media_asset_id" IS NOT NULL)
  );

ALTER TABLE "media_assets"
  ADD CONSTRAINT "media_assets_size_positive_chk" CHECK ("size_bytes" > 0);

COMMIT;
