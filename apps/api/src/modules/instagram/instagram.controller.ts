import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '@/modules/auth/guards/jwt-auth.guard';
import { CompanyGuard } from '@/common/guards/company.guard';
import { BranchGuard } from '@/common/guards/branch.guard';
import { PermissionsGuard } from '@/common/guards/permissions.guard';
import { RequirePermissions } from '@/common/decorators/permissions.decorator';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { AuthUser } from '@/common/types/auth-user.type';
import { InstagramAccountsService } from './instagram-accounts.service';
import { InstagramConversationsService } from './instagram-conversations.service';
import {
  ConnectInstagramDto,
  CreateInstagramLeadDto,
  InstagramRoutingDto,
  QueryInstagramConversationsDto,
  SendInstagramMessageDto,
} from './dto/instagram.dto';

@UseGuards(JwtAuthGuard, CompanyGuard, BranchGuard, PermissionsGuard)
@Controller('instagram')
export class InstagramController {
  constructor(
    private readonly accounts: InstagramAccountsService,
    private readonly conversations: InstagramConversationsService,
  ) {}

  @RequirePermissions('company_settings.view')
  @Get('accounts')
  listAccounts(@CurrentUser() user: AuthUser) {
    return this.accounts.list(user);
  }

  @RequirePermissions('company_settings.edit')
  @Post('accounts')
  connect(@CurrentUser() user: AuthUser, @Body() dto: ConnectInstagramDto) {
    return this.accounts.connect(user, dto);
  }

  @RequirePermissions('company_settings.edit')
  @Patch('accounts/:id')
  updateAccount(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: InstagramRoutingDto,
  ) {
    return this.accounts.update(user, id, dto);
  }

  @RequirePermissions('company_settings.edit')
  @Delete('accounts/:id')
  disconnect(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.accounts.disconnect(user, id);
  }

  @RequirePermissions('leads.assign')
  @Get('conversations')
  listConversations(
    @CurrentUser() user: AuthUser,
    @Query() query: QueryInstagramConversationsDto,
  ) {
    return this.conversations.list(user, query);
  }

  // Everyone who can see the lead can read its conversation.
  @RequirePermissions('leads.view')
  @Get('conversations/:id')
  findConversation(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.conversations.findOne(user, id);
  }

  @RequirePermissions('leads.edit')
  @Post('conversations/:id/messages')
  reply(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: SendInstagramMessageDto,
  ) {
    return this.conversations.reply(user, id, dto.text);
  }

  // A POST because each call is paid for: nothing should prefetch it.
  @RequirePermissions('leads.assign')
  @Post('conversations/:id/lead-draft')
  draftLead(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.conversations.draftLead(user, id);
  }

  @RequirePermissions('leads.assign')
  @Post('conversations/:id/lead')
  createLead(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: CreateInstagramLeadDto,
  ) {
    return this.conversations.createLead(user, id, dto);
  }
}
