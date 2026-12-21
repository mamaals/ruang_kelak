import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';
import { randomUUID } from 'node:crypto';
import { CONFIG, readConfig } from './common/config/env';
import { throttle } from './common/config/throttle.constants';
import { CapsuleLockService } from './common/capsule-lock.service';
import { PrismaService } from './common/prisma.service';
import { AuthController } from './modules/auth/auth.controller';
import { AuthService } from './modules/auth/auth.service';
import { CsrfGuard, JwtAuthGuard } from './modules/auth/guards';
import { LoginFailures } from './modules/auth/login-failures';
import { createPasswordHasher, PasswordHasher } from './modules/auth/password-hasher';
import { BlocksController } from './modules/blocks/blocks.controller';
import { BlocksService } from './modules/blocks/blocks.service';
import { MediaCleanupService } from './modules/media/media-cleanup.service';
import { MediaController } from './modules/media/media.controller';
import { MediaStorageService } from './modules/media/media-storage.service';
import { MediaService } from './modules/media/media.service';
import { DraftEditorUploadGuard, StagedUploadCleanup } from './modules/media/media-upload';
import { CapsuleAuthzService } from './modules/capsules/capsule-authz.service';
import { CollaborationGateway } from './modules/collaboration/collaboration.gateway';
import { RealtimeEventsService } from './modules/collaboration/realtime-events.service';
import { YjsDocumentService } from './modules/collaboration/yjs-document.service';
import { CapsulesController } from './modules/capsules/capsules.controller';
import { ActivityController } from './modules/activity/activity.controller';
import { ActivityService } from './modules/activity/activity.service';
import { MailTransport, createMailTransport } from './modules/notifications/mail-transport';
import { NotificationsService } from './modules/notifications/notifications.service';
import { NotificationWorkerService } from './modules/notifications/notification-worker.service';
import { CapsulesService } from './modules/capsules/capsules.service';
import { LifecycleController } from './modules/lifecycle/lifecycle.controller';
import { CapsuleLifecycleService } from './modules/lifecycle/lifecycle.service';
import { LifecycleSchedulerService } from './modules/lifecycle/lifecycle-scheduler.service';
import { LifecycleEventsSeam } from './modules/lifecycle/lifecycle-events.seam';
import { HealthController } from './modules/health/health.controller';
import { HealthService } from './modules/health/health.service';
import { InvitationNotificationSeam } from './modules/sharing/invitation-notification.seam';
import { MembershipEventsService } from './modules/sharing/membership-events.service';
import { SharingThrottleGuard } from './modules/sharing/sharing-throttle.guard';
import { InvitationsController, SharingController } from './modules/sharing/sharing.controller';
import { SharingService } from './modules/sharing/sharing.service';
import { UsersController } from './modules/users/users.controller';
import { UsersService } from './modules/users/users.service';

@Module({
  imports: [
    JwtModule.register({}), ThrottlerModule.forRoot([throttle.global]),
    LoggerModule.forRoot({ pinoHttp: {
      level: process.env.NODE_ENV === 'test' ? 'silent' : 'info',
      genReqId(req, res) {
        const input = req.headers['x-request-id'];
        const id = typeof input === 'string' && /^[a-zA-Z0-9._-]{1,80}$/.test(input) ? input : randomUUID();
        res.setHeader('X-Request-Id', id);
        return id;
      },
      serializers: { req: req => ({ id: req.id, method: req.method, path: req.url?.split('?')[0] }) },
      redact: { paths: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]',
        '*.password', '*.passwordHash', '*.confirmPassword', '*.accessToken', '*.refreshToken', '*.token', '*.tokenHash', '*.secret'], remove: true },
    } }),
  ],

  controllers: [AuthController, CapsulesController, LifecycleController, ActivityController, HealthController, UsersController, BlocksController, MediaController,
    SharingController, InvitationsController],
    
  providers: [PrismaService, UsersService, HealthService, AuthService, LoginFailures, CsrfGuard, JwtAuthGuard,
    CapsuleLockService, CapsuleAuthzService, CapsulesService, BlocksService, SharingService,
    CapsuleLifecycleService, LifecycleSchedulerService, LifecycleEventsSeam,
    ActivityService, NotificationsService, NotificationWorkerService,
    { provide: MailTransport, inject: [CONFIG], useFactory: createMailTransport },
    InvitationNotificationSeam, MembershipEventsService, SharingThrottleGuard,
    RealtimeEventsService, YjsDocumentService, CollaborationGateway,
    MediaStorageService, MediaService, MediaCleanupService, DraftEditorUploadGuard, StagedUploadCleanup,
    { provide: CONFIG, useFactory: () => readConfig() },
    { provide: PasswordHasher, useFactory: createPasswordHasher },
    { provide: APP_GUARD, useClass: ThrottlerGuard }],
})

export class AppModule {}
