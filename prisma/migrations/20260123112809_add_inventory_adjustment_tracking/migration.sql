-- AlterTable
ALTER TABLE "inventory" ADD COLUMN     "lastAdjustmentDate" TIMESTAMP(3),
ADD COLUMN     "lastAdjustmentReason" TEXT;
