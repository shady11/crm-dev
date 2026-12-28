import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Put,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { AuthUser } from '@/common/types/auth-user.type';
import { JwtAuthGuard } from '@/modules/auth/guards/jwt-auth.guard';
import {
  RemovePushSubscriptionDto,
  SavePushSubscriptionDto,
} from './dto/push-subscription.dto';
import { PushService } from './push.service';

/** Notifications on the caller's own devices while the CRM is closed. */
@UseGuards(JwtAuthGuard)
@Controller('notifications/push')
export class PushController {
  constructor(private readonly push: PushService) {}

  /** What a browser needs to subscribe. */
  @Get('key')
  async key() {
    return { publicKey: (await this.push.getKeys()).publicKey };
  }

  @Put('subscription')
  @HttpCode(204)
  save(@CurrentUser() user: AuthUser, @Body() dto: SavePushSubscriptionDto) {
    return this.push.subscribe(user, dto);
  }

  @Delete('subscription')
  @HttpCode(204)
  remove(
    @CurrentUser() user: AuthUser,
    @Body() dto: RemovePushSubscriptionDto,
  ) {
    return this.push.unsubscribe(user, dto.endpoint);
  }
}
