/** Typen fuer bundle-migrations.mjs (wird auch aus den Tests importiert). */
export function listMigrations(dir: string): string[];
export function bundleMigrations(dir: string): { files: string[]; sql: string };
