import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Res,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { memoryStorage } from 'multer';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { JwtAuthGuard } from '@/modules/auth/guards/jwt-auth.guard';
import { CompanyGuard } from '@/common/guards/company.guard';
import { PermissionsGuard } from '@/common/guards/permissions.guard';
import { RequirePermissions } from '@/common/decorators/permissions.decorator';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { AuthUser } from '@/common/types/auth-user.type';
import { UnitLayoutsService } from './unit-layouts.service';

class LayoutBodyDto {
  @IsOptional()
  @IsString()
  @MaxLength(60)
  name?: string;
}

// Floor plans are pictures; 10 MB is plenty for a scanned A3 plan.
const layoutImageUpload = FileInterceptor('image', {
  storage: memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

@UseGuards(JwtAuthGuard, CompanyGuard, PermissionsGuard)
@Controller()
export class UnitLayoutsController {
  constructor(private readonly layouts: UnitLayoutsService) {}

  @RequirePermissions('inventory.view')
  @Get('projects/:projectId/layouts')
  findAll(
    @CurrentUser() user: AuthUser,
    @Param('projectId', ParseUUIDPipe) projectId: string,
  ) {
    return this.layouts.findAll(user, projectId);
  }

  @RequirePermissions('inventory.manage')
  @Post('projects/:projectId/layouts')
  @UseInterceptors(layoutImageUpload)
  create(
    @CurrentUser() user: AuthUser,
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Body() dto: LayoutBodyDto,
    @UploadedFile() image?: Express.Multer.File,
  ) {
    return this.layouts.create(user, projectId, dto.name ?? '', image);
  }

  @RequirePermissions('inventory.manage')
  @Patch('layouts/:id')
  @UseInterceptors(layoutImageUpload)
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: LayoutBodyDto,
    @UploadedFile() image?: Express.Multer.File,
  ) {
    return this.layouts.update(user, id, dto.name, image);
  }

  @RequirePermissions('inventory.manage')
  @Delete('layouts/:id')
  remove(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.layouts.remove(user, id);
  }

  @RequirePermissions('inventory.view')
  @Get('layouts/:id/image')
  async image(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { mimeType, stream } = await this.layouts.getImage(user, id);
    res.set({
      'Content-Type': mimeType,
      'Cache-Control': 'private, max-age=300',
    });
    return new StreamableFile(stream);
  }
}
