import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

import { JwtAuthGuard } from '@/modules/auth/guards/jwt-auth.guard';
import { CompanyGuard } from '@/common/guards/company.guard';
import { BranchGuard } from '@/common/guards/branch.guard';
import { PermissionsGuard } from '@/common/guards/permissions.guard';
import { RequirePermissions } from '@/common/decorators/permissions.decorator';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { AuthUser } from '@/common/types/auth-user.type';
import { TaskStatus } from '@/generated/prisma/client';
import { TasksService } from '@/modules/tasks/tasks.service';

import {
  MANUAL_CHANNELS,
  ManualChannel,
  OutboundMessageService,
} from './outbound-message.service';

class QueryRemindersDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  dealId?: string;
}

class MarkReminderSentDto {
  @IsIn(MANUAL_CHANNELS)
  channel!: ManualChannel;
}

const OUTCOME: Record<ManualChannel, string> = {
  WHATSAPP: 'Reminder sent via WhatsApp',
  PHONE_CALL: 'Client called about the payment',
  OTHER: 'Reminder sent',
};

/**
 * Payment reminders a person sends: with no WhatsApp/SMS gateway yet, the
 * deal's manager sends the prepared text from their own WhatsApp (or calls)
 * and marks it sent here, which closes their reminder task.
 */
@UseGuards(JwtAuthGuard, CompanyGuard, BranchGuard, PermissionsGuard)
@Controller('payment-reminders')
export class PaymentRemindersController {
  constructor(
    private readonly reminders: OutboundMessageService,
    private readonly tasks: TasksService,
  ) {}

  /** Waiting to be sent; or, with dealId, every reminder of that deal. */
  @RequirePermissions('deals.view')
  @Get()
  list(@CurrentUser() user: AuthUser, @Query() query: QueryRemindersDto) {
    return this.reminders.list(user, query);
  }

  @RequirePermissions('deals.manage_payments')
  @Post(':id/sent')
  async markSent(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: MarkReminderSentDto,
  ) {
    const { message, taskId } = await this.reminders.markSent(
      user,
      id,
      dto.channel,
    );
    if (taskId) {
      await this.tasks.closeAutomatedTasks({
        companyId: user.companyId!,
        taskIds: [taskId],
        status: TaskStatus.DONE,
        outcome: OUTCOME[dto.channel],
        actorId: user.id,
      });
    }
    return message;
  }
}
