/*
  Migration: Add product variants and remove inventory
  
  Steps:
  1. Add basePrice column with default value from existing price
  2. Add hasSizes column
  3. Drop the inventory table
  4. Create product_variants table
  5. Drop old price column
*/

-- DropForeignKey
ALTER TABLE "inventory" DROP CONSTRAINT "inventory_productId_fkey";

-- First, add basePrice with a default value, then copy data
ALTER TABLE "products" ADD COLUMN "basePrice" DOUBLE PRECISION DEFAULT 0;

-- Copy existing prices to basePrice
UPDATE "products" SET "basePrice" = COALESCE("price", 0);

-- Make basePrice NOT NULL after setting values
ALTER TABLE "products" ALTER COLUMN "basePrice" SET NOT NULL;
ALTER TABLE "products" ALTER COLUMN "basePrice" DROP DEFAULT;

-- Add hasSizes column
ALTER TABLE "products" ADD COLUMN "hasSizes" BOOLEAN NOT NULL DEFAULT false;

-- Drop old price column
ALTER TABLE "products" DROP COLUMN "price";

-- DropTable inventory
DROP TABLE "inventory";

-- CreateTable product_variants
CREATE TABLE "product_variants" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "size" TEXT NOT NULL,
    "price" DOUBLE PRECISION NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "product_variants_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "product_variants_productId_size_key" ON "product_variants"("productId", "size");

-- AddForeignKey
ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
