CREATE TABLE "ShoppingCategoryPreference" (
    "ownerId" TEXT NOT NULL,
    "normalizedLabel" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    CONSTRAINT "ShoppingCategoryPreference_pkey" PRIMARY KEY ("ownerId", "normalizedLabel"),
    CONSTRAINT "ShoppingCategoryPreference_ownerId_fkey"
        FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
