import { Module } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { APP_GUARD } from "@nestjs/core";
import { ThrottlerModule } from "@nestjs/throttler";
import { REFRESH_IP_THROTTLER, UserThrottlerGuard } from "./common/user-throttler.guard";
import { CommonModule } from "./common/common.module";
import { SlowQueryLogger } from "./common/slow-query-logger";
import { StorageModule } from "./common/storage/storage.module";
import { TypeOrmModule } from "@nestjs/typeorm";
import { DataSource, type DataSourceOptions } from "typeorm";
import { AuthModule } from "./modules/auth/auth.module";
import { RefreshToken } from "./modules/auth/entities/refresh-token.entity";
import { type AppConfig, validateEnv } from "./config/env";
import { LegalController } from "./legal/legal.controller";
import { MIGRATIONS } from "./database/migrations";
import { EmailCode } from "./modules/auth/entities/email-code.entity";
import { AppReleaseController } from "./app-release.controller";
import { HealthController } from "./health.controller";
import { HomeMember } from "./modules/homes/entities/home-member.entity";
import { Home } from "./modules/homes/entities/home.entity";
import { HomesModule } from "./modules/homes/homes.module";
import { CustomCategory } from "./modules/items/entities/custom-category.entity";
import { HiddenCategory } from "./modules/items/entities/hidden-category.entity";
import { Item } from "./modules/items/entities/item.entity";
import { ItemSet } from "./modules/items/entities/item-set.entity";
import { ShopAsk } from "./modules/items/entities/shop-ask.entity";
import { ListShopLock } from "./modules/items/entities/list-shop-lock.entity";
import { Pin } from "./modules/items/entities/pin.entity";
import { ShoppingList } from "./modules/items/entities/shopping-list.entity";
import { TripReceipt } from "./modules/items/entities/trip-receipt.entity";
import { ItemImage } from "./modules/items/entities/item-image.entity";
import { ItemsModule } from "./modules/items/items.module";
import { NotificationsModule } from "./modules/notifications/notifications.module";
import { SyncModule } from "./modules/sync/sync.module";
import { HistoryModule } from "./modules/history/history.module";
import { MaintenanceModule } from "./modules/maintenance/maintenance.module";
import { IconsModule } from "./modules/icons/icons.module";
import { PushToken } from "./modules/notifications/entities/push-token.entity";
import { User } from "./users/user.entity";

/**
 * The database connection pool (node-postgres). Without limits a request whose
 * connection never comes, or whose query never ends, waits forever and holds
 * its place; with them it fails in seconds, the app retries, and the
 * connection is freed. See https://node-postgres.com/apis/pool and
 * https://www.postgresql.org/docs/current/runtime-config-client.html
 */
const POOL = {
  // Connections at most: the free Postgres plan allows about 100, shared with migrations and tools.
  max: 10,
  // Waiting for a free connection, or for a new one to open (also after the database wakes).
  connectionTimeoutMillis: 10_000,
  // An unused connection is closed after this.
  idleTimeoutMillis: 30_000,
  // TCP keep-alive, so a connection dropped by the network is noticed.
  keepAlive: true,
  // One statement may run this long; the app gives up on a request after 20 s.
  statement_timeout: 15_000,
  // A transaction left open and idle (a bug or a lost client) is ended after this.
  idle_in_transaction_session_timeout: 30_000,
};

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    ThrottlerModule.forRoot([{ name: "default", ttl: 60_000, limit: 120 }, REFRESH_IP_THROTTLER]),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<AppConfig, true>) => {
        const databaseUrl = config.get("DATABASE_URL", { infer: true });
        const useSsl =
          config.get("DATABASE_SSL", { infer: true }) === "true" ||
          /sslmode=(require|verify-full|verify-ca|prefer)/i.test(databaseUrl);
        const url = databaseUrl.replace(/([?&])sslmode=[^&]*/gi, "$1").replace(/[?&]$/, "");

        return {
          type: "postgres" as const,
          url,
          ...(useSsl ? { ssl: { rejectUnauthorized: false } } : {}),
          entities: [
            User,
            RefreshToken,
            Home,
            HomeMember,
            Item,
            ShoppingList,
            ListShopLock,
            Pin,
            PushToken,
            CustomCategory,
            HiddenCategory,
            TripReceipt,
            ItemImage,
            EmailCode,
            ShopAsk,
            ItemSet,
          ],
          migrations: MIGRATIONS,
          // One transaction per migration, so a migration can opt out (an index
          // built "concurrently" cannot run inside a transaction).
          migrationsTransactionMode: "each" as const,
          // Run in dataSourceFactory below, before the pool opens.
          migrationsRun: false,
          // Any query slower than this is written to the log with its SQL.
          maxQueryExecutionTime: 200,
          logger: new SlowQueryLogger(),
          extra: POOL,
        };
      },
      // Migrations first, on a connection of their own without the request time
      // limits (a migration may rightly take minutes); then the request pool.
      dataSourceFactory: async (options) => {
        const base = options as DataSourceOptions;
        const migrator = new DataSource({
          ...base,
          extra: { ...POOL, max: 1, statement_timeout: 0, idle_in_transaction_session_timeout: 0 },
        } as DataSourceOptions);
        await migrator.initialize();
        try {
          await migrator.runMigrations({ transaction: "each" });
        } finally {
          await migrator.destroy();
        }
        return new DataSource(base).initialize();
      },
    }),
    CommonModule,
    StorageModule,
    AuthModule,
    HomesModule,
    ItemsModule,
    NotificationsModule,
    SyncModule,
    HistoryModule,
    MaintenanceModule,
    IconsModule,
  ],
  controllers: [HealthController, AppReleaseController, LegalController],
  providers: [{ provide: APP_GUARD, useClass: UserThrottlerGuard }],
})
export class AppModule {}
