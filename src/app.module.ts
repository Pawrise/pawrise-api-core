import { DynamicModule, MiddlewareConsumer, Module, NestModule, type Type } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { ProblemDetailsFilter } from './common/problem-details.filter';
import { RequestContextMiddleware } from './common/request-context';
import { ENV, loadEnv, type Env } from './config/env';
import { AccountPurgeTokenGuard } from './features/account-purge/account-purge-token.guard';
import { AccountPurgeController } from './features/account-purge/account-purge.controller';
import { AccountPurgeService } from './features/account-purge/account-purge.service';
import { BreedsController } from './features/breeds/breeds.controller';
import { CollarController } from './features/collar/collar.controller';
import { CollarService } from './features/collar/collar.service';
import { ChatController } from './features/chat/chat.controller';
import { ChatService } from './features/chat/chat.service';
import { LocationScenarioController } from './features/dev/location.controller';
import { ScenarioController } from './features/dev/scenario.controller';
import { HealthController } from './features/health/health.controller';
import { HealthService } from './features/health/health.service';
import { InternalTokenGuard } from './features/internal/internal-token.guard';
import { InternalController } from './features/internal/internal.controller';
import { LocationController } from './features/location/location.controller';
import { PetPosition } from './features/location/pet-position';
import { NotificationsController } from './features/notifications/notifications.controller';
import { NotificationsService } from './features/notifications/notifications.service';
import { PetsController } from './features/pets/pets.controller';
import { PetsService } from './features/pets/pets.service';
import { PhotoController } from './features/pets/photo.controller';
import { ProbeController } from './features/probe/probe.controller';
import { RemindersController } from './features/reminders/reminders.controller';
import { RemindersService } from './features/reminders/reminders.service';
import { AuthGuard } from './features/shared/auth.guard';
import { Notifier } from './features/shared/notifier';
import { Pets } from './features/shared/pets';
import { SharingController } from './features/sharing/sharing.controller';
import { SharingService } from './features/sharing/sharing.service';
import { ZonesController } from './features/zones/zones.controller';
import { ZonesService } from './features/zones/zones.service';
import { Assistant, HttpAssistant } from './infra/assistant';
import { Clock } from './infra/clock';
import { ACCESS_TOKEN_KEYS, AccessTokens, remoteAccessTokenKeys } from './infra/jwt/access-tokens';
import { PhotoStorage } from './infra/photo-storage';
import { PrismaService } from './infra/prisma.service';
import { HttpUserDirectory, UserDirectory } from './infra/user-directory';

@Module({})
export class AppModule implements NestModule {
  /** Module construit à partir de la configuration (les tests passent la leur). */
  static forRoot(env: Env = loadEnv()): DynamicModule {
    const controllers: Type[] = [
      PetsController,
      PhotoController,
      BreedsController,
      CollarController,
      HealthController,
      RemindersController,
      LocationController,
      ZonesController,
      NotificationsController,
      ChatController,
      SharingController,
      InternalController,
      AccountPurgeController,
      ProbeController,
    ];
    if (env.DEV_ROUTES) controllers.push(ScenarioController, LocationScenarioController);

    return {
      module: AppModule,
      controllers,
      providers: [
        { provide: ENV, useValue: env },
        { provide: APP_FILTER, useClass: ProblemDetailsFilter },
        { provide: ACCESS_TOKEN_KEYS, useFactory: () => remoteAccessTokenKeys(env) },
        PrismaService,
        PhotoStorage,
        Clock,
        AccessTokens,
        AuthGuard,
        InternalTokenGuard,
        AccountPurgeTokenGuard,
        AccountPurgeService,
        Pets,
        PetsService,
        CollarService,
        HealthService,
        Notifier,
        RemindersService,
        PetPosition,
        ZonesService,
        NotificationsService,
        ChatService,
        SharingService,
        { provide: UserDirectory, useClass: HttpUserDirectory },
        { provide: Assistant, useClass: HttpAssistant },
      ],
    };
  }

  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestContextMiddleware).forRoutes('*path');
  }
}
