-- AlterTable
ALTER TABLE "ingredients" ADD COLUMN     "lastAdjustmentDate" TIMESTAMP(3),
ADD COLUMN     "lastAdjustmentReason" TEXT;

-- AlterTable
ALTER TABLE "inventory" ADD COLUMN     "expiryDate" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "products" ADD COLUMN     "brand" TEXT,
ADD COLUMN     "isInventoryOnly" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "unitType" TEXT;
