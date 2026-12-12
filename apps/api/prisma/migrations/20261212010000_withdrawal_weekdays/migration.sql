ALTER TABLE "FinancialSettings"
ADD COLUMN "withdrawalWeekdays" INTEGER[] NOT NULL DEFAULT ARRAY[0, 1, 2, 3, 4, 5, 6];
