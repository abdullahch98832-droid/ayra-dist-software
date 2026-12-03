/**
 * The newest migration this version of the application needs. Every migration records its own
 * number in app_settings.schema_version (database.test.ts checks this).
 */
export const REQUIRED_MIGRATION = "20261217100000_expense_register_title.sql";
export const REQUIRED_VERSION = REQUIRED_MIGRATION.slice(0, 14);
