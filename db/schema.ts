import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const tournamentState = sqliteTable('tournament_state', {
  id: text('id').primaryKey(),
  bundleJson: text('bundle_json').notNull(),
  version: integer('version').notNull().default(1),
  updatedAt: text('updated_at').notNull(),
});

export const admins = sqliteTable('admins', {
  id: text('id').primaryKey(),
  login: text('login').notNull(),
  displayName: text('display_name').notNull(),
  pinSalt: text('pin_salt').notNull(),
  pinHash: text('pin_hash').notNull(),
  pinIterations: integer('pin_iterations').notNull().default(120000),
  active: integer('active').notNull().default(1),
  createdAt: text('created_at').notNull(),
}, (table) => [uniqueIndex('idx_admins_login').on(table.login)]);

export const auditLog = sqliteTable('audit_log', {
  id: text('id').primaryKey(),
  tournamentId: text('tournament_id').notNull(),
  actorId: text('actor_id').notNull(),
  actorName: text('actor_name').notNull(),
  action: text('action').notNull(),
  createdAt: text('created_at').notNull(),
}, (table) => [index('idx_audit_log_tournament_created').on(table.tournamentId, table.createdAt)]);

export const loginAttempts = sqliteTable('login_attempts', {
  key: text('key').primaryKey(),
  failures: integer('failures').notNull().default(0),
  windowStarted: integer('window_started').notNull(),
});
