import { Module } from '@nestjs/common';
import { PrismaModule } from '@/database/prisma.module';
import { RbacModule } from '@/modules/rbac/rbac.module';
import { DashboardController } from './dashboard.controller';
import { DashboardOverviewService } from './dashboard-overview.service';
import { DashboardTeamService } from './dashboard-team.service';
import { DashboardPersonalService } from './dashboard-personal.service';
import { DashboardFinanceService } from './dashboard-finance.service';
import { DashboardFunnelService } from './dashboard-funnel.service';

@Module({
  imports: [PrismaModule, RbacModule],
  controllers: [DashboardController],
  providers: [
    DashboardOverviewService,
    DashboardTeamService,
    DashboardPersonalService,
    DashboardFinanceService,
    DashboardFunnelService,
  ],
})
export class DashboardModule {}
