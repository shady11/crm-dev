import { ApproveDiscountDto } from '../dto/approve-discount.dto';
import { RequestDiscountDto } from '../dto/request-discount.dto';
import {
  Body,
  Controller,
  Get,
  Param,
  ParseEnumPipe,
  Post,
  Put,
  Query,
  Res,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import type { Response } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import { unitsImportMulterOptions as importMulterOptions } from '@/modules/units/units-import.constants';
import { DocumentType } from '@/generated/prisma/client';
import { JwtAuthGuard } from '@/modules/auth/guards/jwt-auth.guard';
import { CompanyGuard } from '@/common/guards/company.guard';
import { BranchGuard } from '@/common/guards/branch.guard';
import { PermissionsGuard } from '@/common/guards/permissions.guard';
import { RequirePermissions } from '@/common/decorators/permissions.decorator';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { AuthUser } from '@/common/types/auth-user.type';

import { DealsService } from '../services/deals.service';
import { DealQueryDto } from '../dto/deal-query.dto';
import { ReserveUnitDto } from '../dto/reserve-unit.dto';
import { DiscountApproversQueryDto } from '../dto/discount-approvers-query.dto';
import { ExtendReservationDto } from '@/modules/deals/dto/extend-reservation.dto';
import { SignContractDto } from '@/modules/deals/dto/sign-contract.dto';
import { CancelDealDto } from '@/modules/deals/dto/cancel-deal.dto';
import { RejectDiscountDto } from '@/modules/deals/dto/reject-discount.dto';
import { GeneratePaymentScheduleDto } from '@/modules/deals/dto/payments/generate-payment-schedule.dto';
import { UpdatePaymentScheduleDto } from '@/modules/deals/dto/payments/update-payment-schedule.dto';
import { CreatePaymentDto } from '@/modules/deals/dto/payments/create-payment.dto';
import { PaymentScheduleService } from '@/modules/deals/services/payments/payment-schedule.service';
import { PaymentService } from '@/modules/deals/services/payments/payment.service';
import { PaymentReceiptService } from '@/modules/deals/services/payments/payment-receipt.service';
import { PaymentVoidService } from '@/modules/deals/services/payments/payment-void.service';
import { VoidPaymentDto } from '@/modules/deals/dto/payments/void-payment.dto';
import { SetCoBuyersDto } from '@/modules/deals/dto/set-co-buyers.dto';
import { DealBuyersService } from '@/modules/deals/services/deal-buyers.service';
import { ReassignManagerDto } from '@/common/dto/reassign-manager.dto';
import { DealsImportService } from '@/modules/deals/import/deals-import.service';
import { DealHandoverService } from '@/modules/deals/services/deal-handover.service';
import { RemeasureDealDto } from '@/modules/deals/dto/remeasure-deal.dto';
import { HandOverDealDto } from '@/modules/deals/dto/hand-over-deal.dto';

@UseGuards(JwtAuthGuard, CompanyGuard, BranchGuard, PermissionsGuard)
@Controller('deals')
export class DealsController {
  constructor(
    private readonly dealsService: DealsService,
    private readonly paymentScheduleService: PaymentScheduleService,
    private readonly paymentService: PaymentService,
    private readonly paymentReceipts: PaymentReceiptService,
    private readonly paymentVoids: PaymentVoidService,
    private readonly dealBuyers: DealBuyersService,
    private readonly dealsImport: DealsImportService,
    private readonly dealHandover: DealHandoverService,
  ) {}

  @RequirePermissions('deals.view')
  @Get()
  findAll(@CurrentUser() user: AuthUser, @Query() query: DealQueryDto) {
    return this.dealsService.findAll(user, query);
  }

  @RequirePermissions('deals.create')
  @Post('reserve')
  reserve(@CurrentUser() user: AuthUser, @Body() dto: ReserveUnitDto) {
    return this.dealsService.reserveUnit(user, dto);
  }

  // Sales made before the CRM, with what was paid and the installments
  // left. The service also checks deals.manage, deals.manage_payments and
  // deals.approve_discount. ?preview=true saves nothing.
  @RequirePermissions('deals.create')
  @Post('import')
  @UseInterceptors(FileInterceptor('file', importMulterOptions))
  importDeals(
    @CurrentUser() user: AuthUser,
    @UploadedFile() file: Express.Multer.File,
    @Query('preview') preview?: string,
  ) {
    return this.dealsImport.importFromFile(user, file, preview === 'true');
  }

  @RequirePermissions('deals.create')
  @Get('import-sample')
  async importSample(
    @Query('lang') lang: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.set({
      'Content-Type':
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="deals-import-sample.xlsx"',
    });
    return new StreamableFile(await this.dealsImport.buildSample(lang));
  }

  @RequirePermissions('deals.view')
  @Get('status-summary')
  getStatusSummary(
    @CurrentUser() user: AuthUser,
    @Query('projectId') projectId?: string,
    @Query('branchId') branchId?: string,
    @Query('mine') mine?: string,
  ) {
    return this.dealsService.getStatusSummary(
      user,
      projectId,
      branchId,
      mine === 'true',
    );
  }

  // E2E-7: the reservation form says whether a discount needs approval and
  // who decides it, before the manager books. Declared before ':id'.
  @RequirePermissions('deals.create')
  @Get('discount-approvers')
  discountApprovers(
    @CurrentUser() user: AuthUser,
    @Query() query: DiscountApproversQueryDto,
  ) {
    return this.dealsService.discountApproversFor(
      user,
      query.percent,
      query.clientId,
    );
  }

  // Declared before ':id' so it isn't captured as a deal id.
  @RequirePermissions('deals.view')
  @Get('reservation-policy')
  getReservationPolicy(@CurrentUser() user: AuthUser) {
    return this.dealsService.getReservationPolicy(user);
  }

  @RequirePermissions('deals.view')
  @Get(':id')
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.dealsService.findOne(user, id);
  }

  @RequirePermissions('deals.manage')
  @Post(':id/extend')
  extendReservation(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: ExtendReservationDto,
  ) {
    return this.dealsService.extendReservation(user, id, dto);
  }

  // SH-11: a manager at the extension limit asks a team lead to go past it.
  @RequirePermissions('deals.manage')
  @Post(':id/extension-request')
  requestExtension(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.dealsService.requestExtension(user, id);
  }

  @RequirePermissions('deals.manage')
  @Post(':id/sign-contract')
  signContract(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: SignContractDto,
  ) {
    return this.dealsService.signContract(user, id, dto);
  }

  // The survey's real area settles the price: it moves money, so it is
  // Finance's (or whoever takes payments).
  @RequirePermissions('deals.manage_payments')
  @Post(':id/remeasure')
  remeasure(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: RemeasureDealDto,
  ) {
    return this.dealHandover.remeasure(user, id, dto);
  }

  @RequirePermissions('deals.manage')
  @Post(':id/handover')
  handOver(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: HandOverDealDto,
  ) {
    return this.dealHandover.handOver(user, id, dto);
  }

  @RequirePermissions('deals.manage')
  @Put(':id/co-buyers')
  setCoBuyers(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: SetCoBuyersDto,
  ) {
    return this.dealBuyers.set(user, id, dto);
  }

  @RequirePermissions('deals.manage')
  @Post(':id/activate')
  activate(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.dealsService.activate(user, id);
  }

  // SH-A1: a SALES_HEAD moving a deal between their own team's
  // SALES_MANAGERs. COMPANY_ADMIN included (via the default role bundle) for
  // oversight parity with cancel below; SALES_MANAGER is deliberately
  // excluded — this is a team-lead action, not something a rank-and-file
  // manager grants themselves.
  @RequirePermissions('deals.reassign')
  @Post(':id/reassign')
  reassignManager(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: ReassignManagerDto,
  ) {
    return this.dealsService.reassignManager(user, id, dto);
  }

  // SALES_MANAGER excluded from deals.approve_discount — approving/rejecting
  // a discount is exactly the authority this permission exists to check, so
  // the requester can never be their own approver. DealsService.approveDiscount
  // /rejectDiscount still check the requested amount against the actor's own
  // band on top of this.
  @RequirePermissions('deals.approve_discount')
  @Post(':id/discount/approve')
  approveDiscount(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: ApproveDiscountDto,
  ) {
    return this.dealsService.approveDiscount(user, id, dto);
  }

  // E2E-21: a new discount on a reservation with none pending. Within the
  // asker's own limit it applies at once; above it, it waits for approval
  // like one asked for at booking.
  @RequirePermissions('deals.manage')
  @Post(':id/discount/request')
  requestDiscount(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: RequestDiscountDto,
  ) {
    return this.dealsService.requestDiscount(user, id, dto);
  }

  @RequirePermissions('deals.approve_discount')
  @Post(':id/discount/reject')
  rejectDiscount(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: RejectDiscountDto,
  ) {
    return this.dealsService.rejectDiscount(user, id, dto);
  }

  @RequirePermissions('deals.cancel')
  @Post(':id/cancel')
  cancel(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: CancelDealDto,
  ) {
    return this.dealsService.cancelDeal(user, id, dto);
  }

  @RequirePermissions('deals.manage_payments')
  @Post(':id/payment-schedule')
  generateSchedule(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: GeneratePaymentScheduleDto,
  ) {
    return this.paymentScheduleService.generate(user, id, dto);
  }

  @RequirePermissions('deals.manage_payments')
  @Put(':id/payment-schedule')
  updateSchedule(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdatePaymentScheduleDto,
  ) {
    return this.paymentScheduleService.update(user, id, dto);
  }

  @RequirePermissions('deals.manage_payments')
  @Post(':id/payments')
  recordPayment(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: CreatePaymentDto,
  ) {
    return this.paymentService.create(user, id, dto);
  }

  // FIN-8: issued by whoever records payments, so Finance can hand one over.
  // Returns the Document; the file comes from GET /documents/:id/download.
  @RequirePermissions('deals.manage_payments')
  @Post(':id/payments/:paymentId/receipt')
  receipt(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('paymentId') paymentId: string,
  ) {
    return this.paymentReceipts.getOrCreate(user, id, paymentId);
  }

  // FIN-3: takes a mistyped payment off the books, with a reason.
  @RequirePermissions('deals.void_payments')
  @Post(':id/payments/:paymentId/void')
  voidPayment(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('paymentId') paymentId: string,
    @Body() dto: VoidPaymentDto,
  ) {
    return this.paymentVoids.void(user, id, paymentId, dto);
  }

  @RequirePermissions('deals.manage')
  @Post(':id/complete')
  complete(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.dealsService.complete(user, id);
  }

  @RequirePermissions('documents.generate')
  @Post(':id/documents/:type/generate')
  generateDocument(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('type', new ParseEnumPipe(DocumentType)) type: DocumentType,
  ) {
    return this.dealsService.generateDocument(user, id, type);
  }
}
