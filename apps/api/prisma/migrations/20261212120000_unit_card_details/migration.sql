-- Richer unit card: finishing, views, ceiling height, balcony area,
-- cadastral number, and floor-plan layouts shared by many units.

-- CreateEnum
CREATE TYPE "UnitFinishing" AS ENUM ('ROUGH', 'WHITE_BOX', 'FINISHED', 'FURNISHED');

-- CreateEnum
CREATE TYPE "UnitView" AS ENUM ('MOUNTAINS', 'CITY', 'PARK', 'COURTYARD', 'STREET', 'WATER');

-- AlterTable
ALTER TABLE "Unit" ADD COLUMN     "balconyArea" DECIMAL(8,2),
ADD COLUMN     "cadastralNumber" TEXT,
ADD COLUMN     "ceilingHeight" DECIMAL(4,2),
ADD COLUMN     "finishing" "UnitFinishing",
ADD COLUMN     "layoutId" TEXT,
ADD COLUMN     "views" "UnitView"[] DEFAULT ARRAY[]::"UnitView"[];

-- CreateTable
CREATE TABLE "UnitLayout" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "imagePath" TEXT,
    "imageMimeType" TEXT,
    "projectId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "UnitLayout_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "UnitLayout_projectId_idx" ON "UnitLayout"("projectId");

-- CreateIndex
CREATE INDEX "UnitLayout_companyId_idx" ON "UnitLayout"("companyId");

-- CreateIndex
CREATE INDEX "Unit_layoutId_idx" ON "Unit"("layoutId");

-- AddForeignKey
ALTER TABLE "UnitLayout" ADD CONSTRAINT "UnitLayout_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UnitLayout" ADD CONSTRAINT "UnitLayout_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Unit" ADD CONSTRAINT "Unit_layoutId_fkey" FOREIGN KEY ("layoutId") REFERENCES "UnitLayout"("id") ON DELETE SET NULL ON UPDATE CASCADE;

