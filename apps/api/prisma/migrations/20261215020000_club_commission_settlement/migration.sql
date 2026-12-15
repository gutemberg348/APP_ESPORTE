CREATE TYPE "ClubPayoutDirection" AS ENUM ('TO_CLUB', 'TO_COMPANY');

ALTER TABLE "ClubPayout"
ADD COLUMN "direction" "ClubPayoutDirection" NOT NULL DEFAULT 'TO_CLUB';
