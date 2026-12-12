import { Global, Module } from '@nestjs/common';
import { SettingOptionsModule } from '@/modules/setting-options/setting-options.module';
import { PlansController } from './plans.controller';
import { PlansService } from './plans.service';
import { PlanLimitsService } from './plan-limits.service';
import { PlanFeatureGuard } from './plan-feature.guard';
import { PlatformNotificationsService } from './platform-notifications.service';

// Global so the limit checks (ProjectsService, UsersService) and
// @RequireFeature() on other modules' controllers can reach PlanLimitsService
// without each of those modules importing this one.
@Global()
@Module({
  imports: [SettingOptionsModule],
  controllers: [PlansController],
  providers: [
    PlansService,
    PlanLimitsService,
    PlanFeatureGuard,
    PlatformNotificationsService,
  ],
  exports: [PlanLimitsService, PlanFeatureGuard],
})
export class PlansModule {}
