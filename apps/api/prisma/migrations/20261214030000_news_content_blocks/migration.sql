ALTER TABLE "NewsArticle" ADD COLUMN "contentBlocks" JSONB NOT NULL DEFAULT '[]'::jsonb;
