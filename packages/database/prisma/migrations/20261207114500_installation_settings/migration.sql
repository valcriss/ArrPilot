CREATE TABLE "installation_settings" (
    "id" INTEGER NOT NULL PRIMARY KEY CHECK ("id" = 1),
    "locale" TEXT NOT NULL,
    "timeZone" TEXT NOT NULL
);
