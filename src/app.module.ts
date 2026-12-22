import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuthGuard } from './auth/AuthGuard';
import { StripSecretsInterceptor } from './common/StripSecretsInterceptor';
import { ValidationPipe } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { DeviceModule } from './devices/DeviceModule';
import { LocationModule } from './locations/LocationModule';
import { ProfileModule } from './profiles/ProfileModule';
import { SensorModule } from './sensors/SensorModule';
import { ProximityEventModule } from './proximity-events/ProximityEventModule';
import { AiModule } from './ai/AiModule';
import { HouseholdsModule } from './households/HouseholdsModule';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
    }),
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 120 }]),
    DeviceModule,
    LocationModule,
    ProfileModule,
    SensorModule,
    ProximityEventModule,
    AiModule,
    HouseholdsModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    {
      provide: APP_PIPE,
      useClass: ValidationPipe,
    },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_INTERCEPTOR, useClass: StripSecretsInterceptor },
  ],
})
export class AppModule {}
