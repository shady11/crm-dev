import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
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
import { ClientsImportService } from '@/modules/clients/import/clients-import.service';
import { JwtAuthGuard } from '@/modules/auth/guards/jwt-auth.guard';
import { CompanyGuard } from '@/common/guards/company.guard';
import { PermissionsGuard } from '@/common/guards/permissions.guard';
import { RequirePermissions } from '@/common/decorators/permissions.decorator';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { AuthUser } from '@/common/types/auth-user.type';
import { BranchGuard } from '@/common/guards/branch.guard';
import { TransferBranchDto } from '@/common/dto/transfer-branch.dto';
import { QueryClientsDto } from '@/modules/clients/dto/query-clients.dto';
import { CreateClientDto } from '@/modules/clients/dto/create-client.dto';
import { UpdateClientDto } from '@/modules/clients/dto/update-client.dto';
import { ClientsService } from '@/modules/clients/clients.service';

@UseGuards(JwtAuthGuard, CompanyGuard, BranchGuard, PermissionsGuard)
@Controller('clients')
export class ClientsController {
  constructor(
    private readonly clientsService: ClientsService,
    private readonly clientsImport: ClientsImportService,
  ) {}

  @RequirePermissions('clients.view')
  @Get()
  findAll(@CurrentUser() user: AuthUser, @Query() query: QueryClientsDto) {
    return this.clientsService.findAll(user, query);
  }

  // A client list from a spreadsheet: creates clients, and fills blanks on
  // known ones for someone who may edit clients. ?preview=true saves nothing.
  @RequirePermissions('clients.create')
  @Post('import')
  @UseInterceptors(FileInterceptor('file', importMulterOptions))
  importClients(
    @CurrentUser() user: AuthUser,
    @UploadedFile() file: Express.Multer.File,
    @Query('preview') preview?: string,
  ) {
    return this.clientsImport.importFromFile(user, file, preview === 'true');
  }

  @RequirePermissions('clients.create')
  @Get('import-sample')
  async importSample(
    @Query('lang') lang: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.set({
      'Content-Type':
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition':
        'attachment; filename="clients-import-sample.xlsx"',
    });
    return new StreamableFile(await this.clientsImport.buildSample(lang));
  }

  @RequirePermissions('clients.view')
  @Get(':id')
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.clientsService.findOne(user, id);
  }

  // Everything that happened with this person, across the client record,
  // the leads they came in as and their deals.
  @RequirePermissions('clients.view')
  @Get(':id/activities')
  listActivities(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.clientsService.listActivities(user, id);
  }

  @RequirePermissions('clients.create')
  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateClientDto) {
    return this.clientsService.create(user, dto);
  }

  @RequirePermissions('clients.edit')
  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateClientDto,
  ) {
    return this.clientsService.update(user, id, dto);
  }

  @RequirePermissions('clients.delete')
  @Delete(':id')
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.clientsService.remove(user, id);
  }

  @RequirePermissions('clients.delete')
  @Post(':id/restore')
  restore(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.clientsService.restore(user, id);
  }

  // BR-D1: branch staff can't see across the boundary, so this can only
  // ever be reached by a company-wide role.
  @RequirePermissions('clients.transfer_branch')
  @Post(':id/transfer-branch')
  transferBranch(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: TransferBranchDto,
  ) {
    return this.clientsService.transferBranch(user, id, dto);
  }
}
