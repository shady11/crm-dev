import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '@/modules/auth/guards/jwt-auth.guard';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { AuthUser } from '@/common/types/auth-user.type';
import {
  CreateSupportRequestDto,
  QuerySupportRequestsDto,
  SupportContactsDto,
  SupportMessageDto,
} from './dto/support.dto';
import { SupportService } from './support.service';

/**
 * Both sides of support. No permission guards the routes: anyone who can
 * sign in may ask for help. Who sees which request, and what only the
 * platform operator does, is decided in SupportService.
 */
@UseGuards(JwtAuthGuard)
@Controller('support')
export class SupportController {
  constructor(private readonly support: SupportService) {}

  @Get('contacts')
  contacts() {
    return this.support.getContacts();
  }

  @Put('contacts')
  updateContacts(
    @CurrentUser() user: AuthUser,
    @Body() dto: SupportContactsDto,
  ) {
    return this.support.updateContacts(user, dto);
  }

  @Get('requests')
  list(@CurrentUser() user: AuthUser, @Query() query: QuerySupportRequestsDto) {
    return this.support.list(user, query);
  }

  @Get('requests/:id')
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.support.findOne(user, id);
  }

  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @Post('requests')
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateSupportRequestDto) {
    return this.support.create(user, dto);
  }

  @Throttle({ default: { ttl: 60_000, limit: 30 } })
  @Post('requests/:id/messages')
  reply(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: SupportMessageDto,
  ) {
    return this.support.reply(user, id, dto.message);
  }

  @Post('requests/:id/close')
  close(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.support.close(user, id);
  }
}
