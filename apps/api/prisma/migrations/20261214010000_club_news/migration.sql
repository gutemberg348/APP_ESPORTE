CREATE TABLE "NewsArticle" (
    "id" TEXT NOT NULL,
    "tenantSlug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "imageUrl" TEXT,
    "videoUrl" TEXT,
    "publishedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "NewsArticle_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "NewsArticle_tenantSlug_publishedAt_id_idx" ON "NewsArticle"("tenantSlug", "publishedAt", "id");
CREATE INDEX "NewsArticle_tenantSlug_updatedAt_id_idx" ON "NewsArticle"("tenantSlug", "updatedAt", "id");
