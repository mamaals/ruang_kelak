CREATE TABLE "document_states" (
    "id" UUID NOT NULL,
    "block_id" UUID NOT NULL,
    "yjs_state" BYTEA NOT NULL,
    "state_vector" BYTEA,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "document_states_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "document_states_revision_nonneg_chk" CHECK ("revision" >= 0)
);

CREATE UNIQUE INDEX "document_states_block_id_key" ON "document_states"("block_id");

ALTER TABLE "document_states" ADD CONSTRAINT "document_states_block_id_fkey"
    FOREIGN KEY ("block_id") REFERENCES "memory_blocks"("id") ON DELETE CASCADE ON UPDATE CASCADE;
