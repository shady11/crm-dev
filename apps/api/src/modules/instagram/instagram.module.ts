import { Module } from '@nestjs/common';
import { LeadsModule } from '@/modules/leads/leads.module';
import { NotificationsModule } from '@/modules/notifications/notifications.module';
import { RbacModule } from '@/modules/rbac/rbac.module';
import { TasksModule } from '@/modules/tasks/tasks.module';
import { InstagramAccountsService } from './instagram-accounts.service';
import { InstagramApiService } from './instagram-api.service';
import { InstagramController } from './instagram.controller';
import { InstagramConversationsService } from './instagram-conversations.service';
import { InstagramNotifierService } from './instagram-notifier.service';
import { InstagramSyncService } from './instagram-sync.service';
import { LeadAgentService } from './lead-agent.service';

@Module({
  imports: [LeadsModule, NotificationsModule, RbacModule, TasksModule],
  controllers: [InstagramController],
  providers: [
    InstagramApiService,
    InstagramAccountsService,
    InstagramConversationsService,
    InstagramNotifierService,
    InstagramSyncService,
    LeadAgentService,
  ],
})
export class InstagramModule {}
