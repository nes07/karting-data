/** Run once in Supabase → SQL Editor if start_time column is missing. */
export const START_TIME_MIGRATION_SQL = `alter table races
  add column if not exists start_time time not null default '12:00:00';`;

export function isStartTimeSchemaError(message: string): boolean {
  return message.includes("start_time") && message.includes("schema cache");
}
