import { Module } from '@nestjs/common';
import { PrismaModule } from '@/database/prisma.module';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { NotificationsCronService } from './notifications-cron.service';
import { PushController } from './push.controller';
import { PushService } from './push.service';
import { AuthModule } from '@/modules/auth/auth.module';
import { NotificationsGateway } from '@/modules/notifications/notifications.gateway';
import { WebsocketModule } from '@/common/websocket/websocket.module';
import { RbacModule } from '@/modules/rbac/rbac.module';

@Module({
  imports: [PrismaModule, AuthModule, WebsocketModule, RbacModule],
  controllers: [PushController, NotificationsController],
  providers: [
    NotificationsService,
    NotificationsCronService,
    NotificationsGateway,
    PushService,
  ],
  exports: [NotificationsService],
})
export class NotificationsModule {}
