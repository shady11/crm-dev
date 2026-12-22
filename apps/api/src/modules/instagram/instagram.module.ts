import { Module } from '@nestjs/common';
import { NotificationsModule } from '@/modules/notifications/notifications.module';
import { RbacModule } from '@/modules/rbac/rbac.module';
import { TasksModule } from '@/modules/tasks/tasks.module';
import { InstagramAccountsService } from './instagram-accounts.service';
import { InstagramApiService } from './instagram-api.service';
import { InstagramController } from './instagram.controller';
import { InstagramConversationsService } from './instagram-conversations.service';
import { InstagramLeadsService } from './instagram-leads.service';
import { InstagramSyncService } from './instagram-sync.service';
import { InstagramTriageService } from './instagram-triage.service';
import { LeadAgentService } from './lead-agent.service';

@Module({
  imports: [NotificationsModule, RbacModule, TasksModule],
  controllers: [InstagramController],
  providers: [
    InstagramApiService,
    InstagramAccountsService,
    InstagramConversationsService,
    InstagramLeadsService,
    InstagramSyncService,
    InstagramTriageService,
    LeadAgentService,
  ],
})
export class InstagramModule {}
