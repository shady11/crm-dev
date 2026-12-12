import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  ActivityAction,
  ActivityType,
  Prisma,
  UnitPriceRequestStatus,
  UnitStatus,
} from '@/generated/prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { AuthUser } from '@/common/types/auth-user.type';
import { hasPermission } from '@/common/utils/permissions.util';
import { activityText } from '@/modules/activities/activity-templates';
import { UnitPriceRequestsService } from './unit-price-requests.service';
import { RepriceMode, RepriceUnitsDto } from './dto/reprice-units.dto';

/** A list price can be changed only while no deal holds the unit. */
const REPRICEABLE_STATUSES: UnitStatus[] = [
  UnitStatus.AVAILABLE,
  UnitStatus.UNAVAILABLE,
];

/** One repricing touches at most this many units. */
export const MAX_REPRICE_UNITS = 5000;

export type RepriceSkipReason = 'underDeal' | 'invalidPrice' | 'changed';

export type RepriceItem = {
  unitId: string;
  number: string;
  block: string;
  floor: number;
  type: string;
  rooms: number | null;
  area: number;
  status: UnitStatus;
  currentPrice: number;
  newPrice: number;
  outcome: 'change' | 'unchanged' | 'skipped';
  skipReason?: RepriceSkipReason;
};

export type RepriceResult = {
  preview: boolean;
  // Set once applied: every price change it made shares it.
  batchId: string | null;
  // The actor's changes wait for an approver instead of applying.
  needsApproval: boolean;
  summary: {
    matched: number;
    toChange: number;
    unchanged: number;
    skipped: number;
    applied: number;
    requested: number;
    totalBefore: number;
    totalAfter: number;
  };
  items: RepriceItem[];
};

/** Rounds to the nearest step, then to the cent so floats don't leak. */
export function roundToStep(value: number, step: number): number {
  const rounded = Math.round(value / step) * step;
  return Math.round(rounded * 100) / 100;
}

export function computeNewPrice(
  price: number,
  area: number,
  mode: RepriceMode,
  value: number,
  rounding: number,
): number {
  let next: number;
  switch (mode) {
    case 'PERCENT':
      next = price * (1 + value / 100);
      break;
    case 'AMOUNT':
      next = price + value;
      break;
    case 'PER_SQM_DELTA':
      next = price + area * value;
      break;
    case 'PER_SQM_SET':
      next = area * value;
      break;
  }
  return roundToStep(next, rounding);
}

/**
 * G10: bulk repricing. Developers raise prices after each construction
 * milestone, often for a slice of a project (a block, some floors, a
 * layout). This works out new prices for every matching unit, shows them
 * first, and on confirm applies them in one transaction.
 *
 * It goes through the same price rules as a one-off edit (SH-2): it needs
 * units.edit_price, and without units.approve_price each change waits as a
 * request. Every change is kept as an APPROVED or PENDING UnitPriceRequest
 * sharing one batchId and the reason given, which is the unit's price
 * history. Units held by a deal keep their price: the deal has its own.
 */
@Injectable()
export class UnitsRepricingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly priceRequests: UnitPriceRequestsService,
  ) {}

  async reprice(
    user: AuthUser,
    projectId: string,
    dto: RepriceUnitsDto,
    preview: boolean,
  ): Promise<RepriceResult> {
    if (!user.companyId) {
      throw new ForbiddenException('User does not belong to a company');
    }
    const companyId = user.companyId;
    this.validate(dto);

    const project = await this.prisma.project.findFirst({
      where: { id: projectId, companyId, deletedAt: null },
      select: { id: true, name: true },
    });
    if (!project) throw new NotFoundException('Project not found');

    const units = await this.prisma.unit.findMany({
      where: this.unitFilter(projectId, dto),
      select: {
        id: true,
        number: true,
        type: true,
        rooms: true,
        area: true,
        price: true,
        status: true,
        block: { select: { name: true } },
        floor: { select: { number: true } },
      },
      orderBy: [
        { block: { name: 'asc' } },
        { floor: { number: 'asc' } },
        { number: 'asc' },
      ],
      take: MAX_REPRICE_UNITS + 1,
    });
    if (units.length > MAX_REPRICE_UNITS) {
      throw new BadRequestException(
        `A repricing can change at most ${MAX_REPRICE_UNITS} units; narrow the filters.`,
      );
    }

    const rounding = dto.rounding ?? 1;
    const items: RepriceItem[] = units.map((unit) => {
      const currentPrice = Number(unit.price);
      const area = Number(unit.area);
      const newPrice = computeNewPrice(
        currentPrice,
        area,
        dto.mode,
        dto.value,
        rounding,
      );
      const base = {
        unitId: unit.id,
        number: unit.number,
        block: unit.block.name,
        floor: unit.floor.number,
        type: unit.type,
        rooms: unit.rooms,
        area,
        status: unit.status,
        currentPrice,
        newPrice,
      };
      if (!REPRICEABLE_STATUSES.includes(unit.status)) {
        return { ...base, outcome: 'skipped', skipReason: 'underDeal' };
      }
      if (!(newPrice > 0)) {
        return { ...base, outcome: 'skipped', skipReason: 'invalidPrice' };
      }
      if (newPrice === currentPrice) return { ...base, outcome: 'unchanged' };
      return { ...base, outcome: 'change' };
    });

    const needsApproval = !hasPermission(user, 'units.approve_price');
    const result: RepriceResult = {
      preview,
      batchId: null,
      needsApproval,
      summary: this.summarize(items),
      items,
    };
    if (preview) return result;

    const toChange = items.filter((item) => item.outcome === 'change');
    if (toChange.length === 0) return result;

    const batchId = randomUUID();
    const note = dto.note?.trim() || null;
    let applied = 0;
    let requested = 0;

    await this.prisma.$transaction(
      async (db) => {
        for (const item of toChange) {
          if (needsApproval) {
            // The unit must still be on sale at the price the preview showed.
            const current = await db.unit.findFirst({
              where: {
                id: item.unitId,
                price: item.currentPrice,
                status: { in: REPRICEABLE_STATUSES },
              },
              select: { id: true },
            });
            if (!current) {
              this.markChanged(item);
              continue;
            }
          } else {
            const { count } = await db.unit.updateMany({
              where: {
                id: item.unitId,
                price: item.currentPrice,
                status: { in: REPRICEABLE_STATUSES },
              },
              data: { price: item.newPrice },
            });
            if (count === 0) {
              this.markChanged(item);
              continue;
            }
          }

          // A newer decision replaces any change still waiting on the unit.
          await db.unitPriceRequest.updateMany({
            where: {
              unitId: item.unitId,
              status: UnitPriceRequestStatus.PENDING,
            },
            data: { status: UnitPriceRequestStatus.CANCELLED },
          });
          const now = new Date();
          await db.unitPriceRequest.create({
            data: {
              companyId,
              unitId: item.unitId,
              currentPrice: item.currentPrice,
              requestedPrice: item.newPrice,
              requestedById: user.id,
              note,
              batchId,
              ...(needsApproval
                ? {}
                : {
                    status: UnitPriceRequestStatus.APPROVED,
                    decidedById: user.id,
                    decidedAt: now,
                  }),
            },
          });
          if (needsApproval) requested++;
          else applied++;
        }

        const changed = toChange.filter((item) => item.outcome === 'change');
        if (changed.length > 0) {
          await db.activity.createMany({
            data: changed.map((item) => ({
              companyId,
              userId: user.id,
              unitId: item.unitId,
              action: ActivityAction.UPDATED_UNIT,
              type: ActivityType.UNIT_UPDATED,
              ...activityText(
                needsApproval ? 'unitPriceChangeRequested' : 'unitRepriced',
                { unit: item.number },
              ),
              metadata: {
                batchId,
                note,
                price: { from: item.currentPrice, to: item.newPrice },
              } satisfies Prisma.InputJsonValue,
            })),
          });
        }
      },
      { timeout: 120_000 },
    );

    await this.priceRequests.notifyRepricedPrices(user, {
      projectId: project.id,
      project: project.name,
      updated: applied,
      requested,
    });

    return {
      ...result,
      batchId,
      summary: { ...this.summarize(items), applied, requested },
    };
  }

  private validate(dto: RepriceUnitsDto) {
    if (dto.mode === 'PERCENT' && (dto.value <= -100 || dto.value > 1000)) {
      throw new BadRequestException(
        'A percentage must be above -100 and at most 1000.',
      );
    }
    if (dto.mode === 'PER_SQM_SET' && dto.value <= 0) {
      throw new BadRequestException('A price per m² must be positive.');
    }
    if (
      dto.floorFrom !== undefined &&
      dto.floorTo !== undefined &&
      dto.floorFrom > dto.floorTo
    ) {
      throw new BadRequestException('floorFrom must not exceed floorTo.');
    }
  }

  private unitFilter(
    projectId: string,
    dto: RepriceUnitsDto,
  ): Prisma.UnitWhereInput {
    const floor: Prisma.IntFilter = {};
    if (dto.floorFrom !== undefined) floor.gte = dto.floorFrom;
    if (dto.floorTo !== undefined) floor.lte = dto.floorTo;
    return {
      projectId,
      deletedAt: null,
      ...(dto.blockIds?.length ? { blockId: { in: dto.blockIds } } : {}),
      ...(Object.keys(floor).length ? { floor: { number: floor } } : {}),
      ...(dto.types?.length ? { type: { in: dto.types } } : {}),
      ...(dto.rooms?.length ? { rooms: { in: dto.rooms } } : {}),
      ...(dto.unitIds?.length ? { id: { in: dto.unitIds } } : {}),
    };
  }

  /** Changed by someone else between the preview and the confirm. */
  private markChanged(item: RepriceItem) {
    item.outcome = 'skipped';
    item.skipReason = 'changed';
  }

  private summarize(items: RepriceItem[]): RepriceResult['summary'] {
    const changing = items.filter((item) => item.outcome === 'change');
    const sumOf = (values: number[]) =>
      Math.round(values.reduce((sum, v) => sum + v, 0) * 100) / 100;
    return {
      matched: items.length,
      toChange: changing.length,
      unchanged: items.filter((item) => item.outcome === 'unchanged').length,
      skipped: items.filter((item) => item.outcome === 'skipped').length,
      applied: 0,
      requested: 0,
      totalBefore: sumOf(changing.map((item) => item.currentPrice)),
      totalAfter: sumOf(changing.map((item) => item.newPrice)),
    };
  }
}
