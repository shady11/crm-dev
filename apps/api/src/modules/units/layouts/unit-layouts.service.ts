import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { extname } from 'node:path';
import { DocumentOwnerType } from '@/generated/prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { AuthUser } from '@/common/types/auth-user.type';
import {
  FILE_STORAGE_PROVIDER,
  type FileStorageProvider,
} from '@/modules/documents/storage/file-storage.interface';

export const LAYOUT_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/**
 * Floor plans ("2A", "3-room corner") a project's units are built to. The
 * image is uploaded once per layout and shown on every unit that uses it:
 * on the unit card, the offer and the chessboard.
 */
@Injectable()
export class UnitLayoutsService {
  private readonly logger = new Logger(UnitLayoutsService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(FILE_STORAGE_PROVIDER)
    private readonly storage: FileStorageProvider,
  ) {}

  async findAll(user: AuthUser, projectId: string) {
    const companyId = this.companyOf(user);
    await this.ensureProject(companyId, projectId);
    const layouts = await this.prisma.unitLayout.findMany({
      where: { projectId, companyId, deletedAt: null },
      select: {
        id: true,
        name: true,
        imagePath: true,
        _count: { select: { units: { where: { deletedAt: null } } } },
      },
      orderBy: { name: 'asc' },
    });
    return layouts.map((layout) => ({
      id: layout.id,
      name: layout.name,
      hasImage: !!layout.imagePath,
      unitsCount: layout._count.units,
    }));
  }

  async create(
    user: AuthUser,
    projectId: string,
    name: string,
    file?: Express.Multer.File,
  ) {
    const companyId = this.companyOf(user);
    await this.ensureProject(companyId, projectId);
    const cleanName = this.cleanName(name);
    await this.ensureNameFree(projectId, cleanName);

    const id = randomUUID();
    const image = file
      ? await this.saveImage(companyId, projectId, file)
      : undefined;
    const layout = await this.prisma.unitLayout.create({
      data: {
        id,
        name: cleanName,
        projectId,
        companyId,
        imagePath: image?.path,
        imageMimeType: image?.mimeType,
      },
    });
    return {
      id: layout.id,
      name: layout.name,
      hasImage: !!image,
      unitsCount: 0,
    };
  }

  async update(
    user: AuthUser,
    id: string,
    name?: string,
    file?: Express.Multer.File,
  ) {
    const companyId = this.companyOf(user);
    const layout = await this.findOwn(companyId, id);
    const cleanName = name === undefined ? undefined : this.cleanName(name);
    if (cleanName && cleanName !== layout.name) {
      await this.ensureNameFree(layout.projectId, cleanName, id);
    }

    const image = file
      ? await this.saveImage(companyId, layout.projectId, file)
      : undefined;
    const updated = await this.prisma.unitLayout.update({
      where: { id },
      data: {
        name: cleanName,
        ...(image
          ? { imagePath: image.path, imageMimeType: image.mimeType }
          : {}),
      },
      select: {
        id: true,
        name: true,
        imagePath: true,
        _count: { select: { units: { where: { deletedAt: null } } } },
      },
    });
    if (image && layout.imagePath) await this.deleteFile(layout.imagePath);

    return {
      id: updated.id,
      name: updated.name,
      hasImage: !!updated.imagePath,
      unitsCount: updated._count.units,
    };
  }

  /** Units keep their other details; they just no longer show this plan. */
  async remove(user: AuthUser, id: string) {
    const companyId = this.companyOf(user);
    const layout = await this.findOwn(companyId, id);
    await this.prisma.$transaction([
      this.prisma.unit.updateMany({
        where: { layoutId: id },
        data: { layoutId: null },
      }),
      this.prisma.unitLayout.update({
        where: { id },
        data: { deletedAt: new Date(), imagePath: null, imageMimeType: null },
      }),
    ]);
    if (layout.imagePath) await this.deleteFile(layout.imagePath);
    return { id };
  }

  async getImage(user: AuthUser, id: string) {
    const companyId = this.companyOf(user);
    const layout = await this.findOwn(companyId, id);
    if (!layout.imagePath) {
      throw new NotFoundException('This layout has no image');
    }
    return {
      mimeType: layout.imageMimeType ?? 'application/octet-stream',
      stream: await this.storage.getStream(layout.imagePath),
    };
  }

  /**
   * Layouts by name for a unit import: "2a" in a file finds "2A".
   */
  async byName(projectId: string) {
    const layouts = await this.prisma.unitLayout.findMany({
      where: { projectId, deletedAt: null },
      select: { id: true, name: true },
    });
    return new Map(layouts.map((l) => [l.name.trim().toLowerCase(), l.id]));
  }

  // ------------------------------------------------------------------

  private companyOf(user: AuthUser) {
    if (!user.companyId) {
      throw new ForbiddenException('User does not belong to a company');
    }
    return user.companyId;
  }

  private async ensureProject(companyId: string, projectId: string) {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, companyId, deletedAt: null },
      select: { id: true },
    });
    if (!project) throw new NotFoundException('Project not found');
  }

  private async findOwn(companyId: string, id: string) {
    const layout = await this.prisma.unitLayout.findFirst({
      where: { id, companyId, deletedAt: null },
    });
    if (!layout) throw new NotFoundException('Layout not found');
    return layout;
  }

  private cleanName(name: string | undefined) {
    const clean = (name ?? '').trim();
    if (!clean || clean.length > 60) {
      throw new BadRequestException(
        'A layout name must be 1 to 60 characters.',
      );
    }
    return clean;
  }

  private async ensureNameFree(
    projectId: string,
    name: string,
    exceptId?: string,
  ) {
    const taken = await this.prisma.unitLayout.findFirst({
      where: {
        projectId,
        deletedAt: null,
        name: { equals: name, mode: 'insensitive' },
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
      select: { id: true },
    });
    if (taken) {
      throw new BadRequestException(
        `The project already has a layout named "${name}".`,
      );
    }
  }

  private async saveImage(
    companyId: string,
    projectId: string,
    file: Express.Multer.File,
  ) {
    if (!LAYOUT_IMAGE_TYPES.includes(file.mimetype)) {
      throw new BadRequestException(
        'A layout image must be JPEG, PNG or WebP.',
      );
    }
    const extension = extname(file.originalname).replace('.', '').toLowerCase();
    const storedName = `layout-${randomUUID()}${extension ? `.${extension}` : ''}`;
    const path = await this.storage.save(
      companyId,
      DocumentOwnerType.PROJECT,
      projectId,
      storedName,
      file.buffer,
    );
    return { path, mimeType: file.mimetype };
  }

  private async deleteFile(path: string) {
    try {
      await this.storage.delete(path);
    } catch (error) {
      // The row no longer points at it; a leftover file is only disk space.
      this.logger.warn(
        `Could not delete layout image ${path}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
