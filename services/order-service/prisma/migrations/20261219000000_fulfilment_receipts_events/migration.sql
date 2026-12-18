-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "customer_email" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "customer_name" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "discount_cents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "payment_brand" TEXT,
ADD COLUMN     "payment_last4" TEXT,
ADD COLUMN     "shipping_address" JSONB,
ADD COLUMN     "shipping_cents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "subtotal_cents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "tracking_number" TEXT;

-- AlterTable
ALTER TABLE "order_items" ADD COLUMN     "discount_percent" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "original_unit_price_cents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "sku" TEXT NOT NULL DEFAULT '';

-- CreateTable
CREATE TABLE "order_events" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "status" TEXT NOT NULL,
    "note" TEXT,
    "actor" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "order_events_order_id_created_at_idx" ON "order_events"("order_id", "created_at");

-- CreateIndex
CREATE INDEX "orders_status_created_at_idx" ON "orders"("status", "created_at");

-- AddForeignKey
ALTER TABLE "order_events" ADD CONSTRAINT "order_events_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Backfill: existing orders get their subtotal and a first timeline entry.
UPDATE "orders" SET "subtotal_cents" = "total_cents" WHERE "subtotal_cents" = 0;
UPDATE "order_items" SET "original_unit_price_cents" = "unit_price_cents" WHERE "original_unit_price_cents" = 0;
INSERT INTO "order_events" ("id", "order_id", "status", "note", "actor", "created_at")
SELECT gen_random_uuid(), o."id", o."status", NULL, 'system', o."created_at"
FROM "orders" o
WHERE NOT EXISTS (SELECT 1 FROM "order_events" e WHERE e."order_id" = o."id");
