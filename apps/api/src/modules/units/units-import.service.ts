import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import {
  Cell,
  isXlsx,
  parseCsv,
  readXlsxRows,
  UnreadableSpreadsheetError,
  writeXlsx,
} from '@/common/utils/spreadsheet.util';
import {
  ActivityAction,
  ActivityType,
  UnitFinishing,
  UnitStatus,
  UnitType,
  UnitView,
} from '@/generated/prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { AuthUser } from '@/common/types/auth-user.type';
import { hasPermission } from '@/common/utils/permissions.util';
import {
  normalizeHeader,
  OPTIONAL_IMPORT_FIELDS,
  REQUIRED_IMPORT_FIELDS,
  UNIT_FINISHING_ALIASES,
  UNIT_VIEW_ALIASES,
  SAMPLE_HEADERS,
  UNIT_IMPORT_COLUMN_ALIASES,
  UNIT_TYPE_ALIASES,
  type UnitImportField,
} from './units-import.constants';
import {
  ImportRowErrorCode,
  ImportUnitRowError,
  ImportUnitsResult,
} from './dto/import-units-result.dto';
import { activityText } from '@/modules/activities/activity-templates';
import { UnitPriceRequestsService } from './unit-price-requests.service';

type ParsedUnitRow = {
  block: string;
  entrance: string;
  floor: number;
  number: string;
  area: number;
  price: number;
  type?: UnitType;
  rooms?: number;
  details: RowDetails;
};

/**
 * The unit card's details a row fills in. A key is present only when its
 * cell had a value: an empty cell leaves the unit's value as it is.
 */
type RowDetails = {
  finishing?: UnitFinishing;
  views?: UnitView[];
  ceilingHeight?: number;
  balconyArea?: number;
  cadastralNumber?: string;
  layout?: string;
};

type UnitDetails = {
  finishing: UnitFinishing | null;
  views: UnitView[];
  ceilingHeight: number | null;
  balconyArea: number | null;
  cadastralNumber: string | null;
  layoutId: string | null;
};

type RowProblem = {
  code: ImportRowErrorCode;
  message: string;
  params?: Record<string, string | number>;
};

/** Distinguishes an expected, row-reportable problem from an unexpected DB error. */
class RowImportError extends Error {
  constructor(readonly problem: RowProblem) {
    super(problem.message);
  }
}

/** A unit the project already has, as the import needs it. */
type ExistingUnit = {
  id: string;
  number: string;
  price: number;
  status: UnitStatus;
  details: UnitDetails;
  createdAtRow?: number;
};

const UNIT_TYPE_VALUES = Object.values(UnitType);

@Injectable()
export class UnitsImportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly priceRequests: UnitPriceRequestsService,
  ) {}

  /**
   * Bulk-creates units for a project from an uploaded CSV/XLSX (CA-C1).
   *
   * CA-7: a row for a unit the project already has (same block and
   * number) is a price update, not a duplicate. Only an AVAILABLE unit
   * takes the new price, through the same SH-2 rules as editing it by hand
   * (applied for someone who approves prices, otherwise sent for
   * approval); a reserved, sold or withdrawn unit keeps its price, since a
   * deal or a decision already depends on it, and is reported back.
   * Rows are processed one at a time, sequentially — never in parallel. The
   * find-or-create caches for Block/Entrance/Floor below are not
   * concurrency-safe (two rows racing to create "Block A" would otherwise
   * create it twice), and sequential processing is what makes each row's
   * success or failure independent of every other row: a single bad row is
   * recorded and skipped, the other 199 are unaffected.
   */
  /**
   * E2E-23: with `preview`, the same checks without saving anything: what
   * would be created, which prices would change (applied, or sent for
   * approval), which stay, and which rows fail. The import itself saved at
   * once, and a re-import applied new prices straight away, with nothing
   * shown first.
   */
  async importFromFile(
    user: AuthUser,
    projectId: string,
    file: Express.Multer.File,
    preview = false,
  ): Promise<ImportUnitsResult> {
    if (!user.companyId) {
      throw new ForbiddenException('User does not belong to a company');
    }

    if (!file) {
      throw new BadRequestException('No file uploaded');
    }

    const project = await this.ensureProjectBelongsToCompany(
      projectId,
      user.companyId,
    );

    const rawRows = await this.parseWorkbook(file.buffer);
    const cache = await this.seedHierarchyCache(projectId);
    const canEditPrice = hasPermission(user, 'units.edit_price');

    const result: ImportUnitsResult = {
      created: 0,
      pricesUpdated: 0,
      pricesRequested: 0,
      detailsUpdated: 0,
      unchanged: 0,
      keptPrices: [],
      failed: 0,
      errors: [],
      ...(preview
        ? { preview: true, newBlocks: [], newLayouts: [], priceChanges: [] }
        : {}),
    };
    const canApprovePrice = hasPermission(user, 'units.approve_price');
    // A preview creates nothing, so units new in this file are tracked
    // here to catch the same unit twice in one file.
    const previewSeen = new Map<string, number>();
    const rowError = (
      row: number,
      problems: RowProblem[],
    ): ImportUnitRowError => ({
      row,
      messages: problems.map((p) => p.message),
      codes: problems.map(({ code, params }) =>
        params ? { code, params } : { code },
      ),
    });

    for (let index = 0; index < rawRows.length; index++) {
      // Row 1 is the header, so the first data row is row 2.
      const rowNumber = index + 2;
      const { row, problems } = this.parseRow(rawRows[index]);

      if (!row) {
        result.errors.push(rowError(rowNumber, problems));
        continue;
      }

      const existing = this.findExisting(cache, row);
      if (preview && !existing) {
        const key = `${row.block.toLowerCase()}::${row.number}`;
        const seenAt = previewSeen.get(key);
        if (seenAt) {
          result.errors.push(
            rowError(rowNumber, [
              {
                code: 'duplicateInFile',
                message: `Unit ${row.number} in block ${row.block} is already on row ${seenAt} of this file`,
                params: { number: row.number, block: row.block, row: seenAt },
              },
            ]),
          );
          continue;
        }
        previewSeen.set(key, rowNumber);
        await this.layoutIdFor(row, projectId, user.companyId, cache, result);
        if (
          !cache.blocks.has(row.block.toLowerCase()) &&
          !result.newBlocks.some(
            (b) => b.toLowerCase() === row.block.toLowerCase(),
          )
        ) {
          result.newBlocks.push(row.block);
        }
        result.created++;
        continue;
      }
      if (existing?.createdAtRow) {
        result.errors.push(
          rowError(rowNumber, [
            {
              code: 'duplicateInFile',
              message: `Unit ${row.number} in block ${row.block} is already on row ${existing.createdAtRow} of this file`,
              params: {
                number: row.number,
                block: row.block,
                row: existing.createdAtRow,
              },
            },
          ]),
        );
        continue;
      }

      if (existing) {
        // Descriptive details apply whatever the unit's status: they don't
        // change what anyone pays.
        const detailsChange = await this.detailsChange(
          row,
          existing,
          projectId,
          user.companyId,
          cache,
          result,
        );
        if (detailsChange) {
          if (!preview) {
            await this.prisma.unit.update({
              where: { id: existing.id },
              data: detailsChange,
            });
            existing.details = { ...existing.details, ...detailsChange };
          }
          result.detailsUpdated++;
        }

        if (existing.price === row.price) {
          if (!detailsChange) result.unchanged++;
        } else if (existing.status !== UnitStatus.AVAILABLE) {
          result.keptPrices.push({
            row: rowNumber,
            block: row.block,
            number: row.number,
            status: existing.status,
            currentPrice: existing.price,
            filePrice: row.price,
          });
        } else if (!canEditPrice) {
          result.errors.push(
            rowError(rowNumber, [
              {
                code: 'priceNotAllowed',
                message: `Unit ${row.number} already exists; changing its price needs the units.edit_price permission`,
                params: { number: row.number },
              },
            ]),
          );
        } else if (preview) {
          result.priceChanges.push({
            row: rowNumber,
            block: row.block,
            number: row.number,
            currentPrice: existing.price,
            filePrice: row.price,
            needsApproval: !canApprovePrice,
          });
          if (canApprovePrice) result.pricesUpdated++;
          else result.pricesRequested++;
        } else {
          try {
            const outcome = await this.priceRequests.handlePriceChange(
              user,
              {
                id: existing.id,
                number: existing.number,
                price: existing.price,
                project: { name: project.name },
              },
              row.price,
              { notify: false },
            );
            if (outcome.outcome === 'apply') {
              await this.prisma.unit.update({
                where: { id: existing.id },
                data: { price: row.price },
              });
              existing.price = row.price;
              result.pricesUpdated++;
            } else {
              result.pricesRequested++;
            }
          } catch {
            result.errors.push(
              rowError(rowNumber, [
                {
                  code: 'rowFailed',
                  message:
                    "Could not update this unit's price. Please check the row and try again.",
                },
              ]),
            );
          }
        }
        continue;
      }

      try {
        const layoutId = await this.layoutIdFor(
          row,
          projectId,
          user.companyId,
          cache,
          result,
        );
        await this.createRow(projectId, row, cache, rowNumber, layoutId);
        result.created++;
      } catch (error) {
        result.errors.push(
          rowError(rowNumber, [
            error instanceof RowImportError
              ? error.problem
              : {
                  code: 'rowFailed',
                  message:
                    'Could not create this unit. Please check the row and try again.',
                },
          ]),
        );
      }
    }

    result.failed = result.errors.length;
    if (preview) return result;
    const priceChanges = result.pricesUpdated + result.pricesRequested;

    if (result.created > 0 || priceChanges > 0) {
      await this.prisma.activity.create({
        data: {
          companyId: user.companyId,
          userId: user.id,
          action: ActivityAction.IMPORTED_UNITS,
          type: ActivityType.UNITS_IMPORTED,
          ...(priceChanges > 0
            ? activityText('unitsImportedWithPrices', {
                units: result.created,
                prices: result.pricesUpdated,
                requested: result.pricesRequested,
              })
            : activityText('unitsImported', { count: result.created })),
          metadata: {
            projectId,
            created: result.created,
            failed: result.failed,
            pricesUpdated: result.pricesUpdated,
            pricesRequested: result.pricesRequested,
            keptPrices: result.keptPrices.length,
          },
        },
      });
    }

    // One notice for the whole file instead of one per unit.
    if (priceChanges > 0) {
      await this.priceRequests.notifyImportedPrices(user, {
        projectId,
        project: project.name,
        updated: result.pricesUpdated,
        requested: result.pricesRequested,
      });
    }

    return result;
  }

  /**
   * CA-7: the sample file, with headers in the reader's language (any of
   * the three is accepted back) and a few example rows.
   */
  buildSample(lang: string): Promise<Buffer> {
    const language = lang === 'ru' || lang === 'ky' ? lang : 'en';
    const headers = SAMPLE_HEADERS[language];
    // Type names in the same language; parseRow() accepts them back.
    const [apartment, commercial] = {
      en: ['Apartment', 'Commercial'],
      ru: ['Квартира', 'Коммерческое'],
      ky: ['Батир', 'Коммерциялык'],
    }[language];
    const fields: UnitImportField[] = [
      'block',
      'entrance',
      'floor',
      'number',
      'area',
      'price',
      'type',
      'rooms',
      'layout',
      'finishing',
      'views',
      'ceilingHeight',
      'balconyArea',
      'cadastralNumber',
    ];
    const [whiteBox, finished, mountains, courtyard] = {
      en: ['White box', 'Finished', 'Mountains', 'Courtyard'],
      ru: ['Предчистовая', 'Чистовая', 'Горы', 'Двор'],
      ky: ['Предчистовая', 'Чистовая', 'Тоолор', 'Короо'],
    }[language];
    const rows = [
      [
        'A',
        '1',
        2,
        '201',
        45.5,
        5200000,
        apartment,
        1,
        '1A',
        whiteBox,
        mountains,
        2.8,
        4.2,
        '',
      ],
      [
        'A',
        '1',
        2,
        '202',
        68,
        7400000,
        apartment,
        2,
        '2B',
        finished,
        `${mountains}, ${courtyard}`,
        2.8,
        5,
        '',
      ],
      [
        'A',
        '1',
        1,
        '101',
        120,
        15000000,
        commercial,
        '',
        '',
        '',
        '',
        3.5,
        '',
        '',
      ],
    ];
    return writeXlsx([
      {
        name: 'Units',
        rows: [fields.map((field) => headers[field]), ...rows],
        columnWidth: 14,
      },
    ]);
  }

  private findExisting(
    cache: HierarchyCache,
    row: ParsedUnitRow,
  ): ExistingUnit | undefined {
    const block = cache.blocks.get(row.block.toLowerCase());
    return block
      ? cache.existingUnits.get(`${block.id}::${row.number}`)
      : undefined;
  }

  /**
   * One row's writes — find-or-create Block, then Entrance, then Floor, then
   * the Unit itself — in a single short transaction scoped to this row only.
   * If the Unit insert fails after a fresh Block/Entrance/Floor was just
   * created for this row, this rolls back only that row's writes instead of
   * leaving an orphaned empty hierarchy chain behind. Earlier rows'
   * successes, already committed in their own transactions, are untouched.
   */
  private async createRow(
    projectId: string,
    row: ParsedUnitRow,
    cache: HierarchyCache,
    rowNumber: number,
    layoutId: string | undefined,
  ) {
    await this.prisma.$transaction(async (tx) => {
      const blockKey = row.block.toLowerCase();
      let block = cache.blocks.get(blockKey);

      if (!block) {
        const order = cache.nextBlockOrder++;
        block = await tx.block.create({
          data: { name: row.block, order, projectId },
          select: { id: true },
        });
        cache.blocks.set(blockKey, block);
      }

      const entranceKey = `${block.id}::${row.entrance.toLowerCase()}`;
      let entrance = cache.entrances.get(entranceKey);

      if (!entrance) {
        const order = cache.nextEntranceOrder.get(block.id) ?? 1;
        entrance = await tx.entrance.create({
          data: { name: row.entrance, order, projectId, blockId: block.id },
          select: { id: true },
        });
        cache.nextEntranceOrder.set(block.id, order + 1);
        cache.entrances.set(entranceKey, entrance);
      }

      const floorKey = `${entrance.id}::${row.floor}`;
      let floor = cache.floors.get(floorKey);

      if (!floor) {
        const order = cache.nextFloorOrder.get(entrance.id) ?? 1;
        floor = await tx.floor.create({
          data: {
            number: row.floor,
            order,
            projectId,
            blockId: block.id,
            entranceId: entrance.id,
          },
          select: { id: true },
        });
        cache.nextFloorOrder.set(entrance.id, order + 1);
        cache.floors.set(floorKey, floor);
      }

      const usedNumbers =
        cache.unitNumbersByBlock.get(block.id) ?? new Set<string>();

      if (usedNumbers.has(row.number)) {
        throw new RowImportError({
          code: 'rowFailed',
          message: `Unit number "${row.number}" already exists in block "${row.block}"`,
        });
      }

      const created = await tx.unit.create({
        data: {
          number: row.number,
          type: row.type ?? UnitType.APARTMENT,
          rooms: row.rooms,
          area: row.area,
          price: row.price,
          finishing: row.details.finishing,
          views: row.details.views,
          ceilingHeight: row.details.ceilingHeight,
          balconyArea: row.details.balconyArea,
          cadastralNumber: row.details.cadastralNumber,
          layoutId,
          projectId,
          blockId: block.id,
          entranceId: entrance.id,
          floorId: floor.id,
        },
      });

      usedNumbers.add(row.number);
      cache.unitNumbersByBlock.set(block.id, usedNumbers);
      // A later row for the same unit is reported as a repeat.
      cache.existingUnits.set(`${block.id}::${row.number}`, {
        id: created.id,
        number: row.number,
        price: row.price,
        status: UnitStatus.AVAILABLE,
        details: {
          finishing: row.details.finishing ?? null,
          views: row.details.views ?? [],
          ceilingHeight: row.details.ceilingHeight ?? null,
          balconyArea: row.details.balconyArea ?? null,
          cadastralNumber: row.details.cadastralNumber ?? null,
          layoutId: layoutId ?? null,
        },
        createdAtRow: rowNumber,
      });
    });
  }

  /**
   * Seeds the find-or-create caches from what already exists in the project,
   * so a name shared between a pre-existing block/entrance/floor and a row in
   * this file resolves to the same one instead of creating a duplicate, and
   * so auto-assigned `order` values continue on from the existing sequence —
   * the same `(last?.order ?? 0) + 1` convention BlocksService/
   * EntrancesService/FloorsService each use in their own create().
   */
  private async seedHierarchyCache(projectId: string): Promise<HierarchyCache> {
    const [blocks, entrances, floors, units, layouts] = await Promise.all([
      this.prisma.block.findMany({
        where: { projectId },
        select: { id: true, name: true, order: true },
      }),
      this.prisma.entrance.findMany({
        where: { projectId },
        select: { id: true, name: true, order: true, blockId: true },
      }),
      this.prisma.floor.findMany({
        where: { projectId },
        select: { id: true, number: true, order: true, entranceId: true },
      }),
      this.prisma.unit.findMany({
        where: { projectId },
        select: {
          id: true,
          number: true,
          blockId: true,
          price: true,
          status: true,
          finishing: true,
          views: true,
          ceilingHeight: true,
          balconyArea: true,
          cadastralNumber: true,
          layoutId: true,
        },
      }),
      this.prisma.unitLayout.findMany({
        where: { projectId, deletedAt: null },
        select: { id: true, name: true },
      }),
    ]);

    const cache: HierarchyCache = {
      blocks: new Map(
        blocks.map((block) => [
          block.name.trim().toLowerCase(),
          { id: block.id },
        ]),
      ),
      entrances: new Map(
        entrances.map((entrance) => [
          `${entrance.blockId}::${entrance.name.trim().toLowerCase()}`,
          { id: entrance.id },
        ]),
      ),
      floors: new Map(
        floors.map((floor) => [
          `${floor.entranceId}::${floor.number}`,
          { id: floor.id },
        ]),
      ),
      unitNumbersByBlock: new Map(),
      existingUnits: new Map(),
      layouts: new Map(
        layouts.map((layout) => [layout.name.trim().toLowerCase(), layout.id]),
      ),
      nextBlockOrder:
        (blocks.reduce((max, block) => Math.max(max, block.order), 0) ?? 0) + 1,
      nextEntranceOrder: new Map(),
      nextFloorOrder: new Map(),
    };

    for (const entrance of entrances) {
      const current = cache.nextEntranceOrder.get(entrance.blockId) ?? 1;
      cache.nextEntranceOrder.set(
        entrance.blockId,
        Math.max(current, entrance.order + 1),
      );
    }

    for (const floor of floors) {
      const current = cache.nextFloorOrder.get(floor.entranceId) ?? 1;
      cache.nextFloorOrder.set(
        floor.entranceId,
        Math.max(current, floor.order + 1),
      );
    }

    for (const unit of units) {
      if (!cache.unitNumbersByBlock.has(unit.blockId)) {
        cache.unitNumbersByBlock.set(unit.blockId, new Set());
      }
      cache.unitNumbersByBlock.get(unit.blockId).add(unit.number);
      cache.existingUnits.set(`${unit.blockId}::${unit.number}`, {
        id: unit.id,
        number: unit.number,
        price: Number(unit.price),
        status: unit.status,
        details: {
          finishing: unit.finishing,
          views: unit.views,
          ceilingHeight:
            unit.ceilingHeight == null ? null : Number(unit.ceilingHeight),
          balconyArea:
            unit.balconyArea == null ? null : Number(unit.balconyArea),
          cadastralNumber: unit.cadastralNumber,
          layoutId: unit.layoutId,
        },
      });
    }

    return cache;
  }

  private async parseWorkbook(
    buffer: Buffer,
  ): Promise<Record<string, unknown>[]> {
    const [header, ...body] = await this.readRows(buffer);

    if (!header) {
      return [];
    }

    const keys = header.map((cell) =>
      normalizeHeader(
        typeof cell === 'string' || typeof cell === 'number'
          ? String(cell)
          : '',
      ),
    );
    this.assertColumnsRecognised(keys.filter(Boolean));

    return body.map((cells) => {
      const normalized: Record<string, unknown> = {};
      keys.forEach((key, index) => {
        if (key) normalized[key] = cells[index] ?? '';
      });
      return normalized;
    });
  }

  /**
   * An .xlsx is a zip ("PK…") and carries its own encoding. Anything else
   * is CSV text, decoded here: UTF-8 when it is valid, otherwise
   * Windows-1251, what Excel in Russian saves "CSV" as (CA-7). CSV cells
   * stay text, so "45,5" and "5 200 000" are read by asNumber() instead of
   * the parser treating the comma as a separator.
   */
  private async readRows(buffer: Buffer): Promise<Cell[][]> {
    if (isXlsx(buffer)) {
      try {
        return await readXlsxRows(buffer);
      } catch (error) {
        if (error instanceof UnreadableSpreadsheetError) {
          throw new BadRequestException(
            'The file is not a readable .xlsx or .csv spreadsheet',
          );
        }
        throw error;
      }
    }

    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    } catch {
      text = new TextDecoder('windows-1251').decode(buffer);
    }
    return parseCsv(text);
  }

  /**
   * CA-7: a file whose headers don't match is one problem, not the same
   * "Block is required…" on every row. Says which columns are missing and
   * which were found, so the person can rename them.
   */
  private assertColumnsRecognised(headers: string[]) {
    const present = new Set(headers);
    const missing = REQUIRED_IMPORT_FIELDS.filter(
      (field) =>
        !UNIT_IMPORT_COLUMN_ALIASES[field].some((alias) => present.has(alias)),
    );
    if (missing.length === 0) return;

    const recognised =
      REQUIRED_IMPORT_FIELDS.length - missing.length > 0 ||
      OPTIONAL_IMPORT_FIELDS.some((field) =>
        UNIT_IMPORT_COLUMN_ALIASES[field].some((alias) => present.has(alias)),
      );
    throw new BadRequestException({
      statusCode: 400,
      error: 'Bad Request',
      code: recognised
        ? 'IMPORT_MISSING_COLUMNS'
        : 'IMPORT_UNRECOGNISED_COLUMNS',
      missing,
      found: headers,
      message: recognised
        ? `The file is missing these columns: ${missing.join(', ')}.`
        : `None of the file's columns were recognised (${headers.join(', ') || 'no header row'}). Expected: ${REQUIRED_IMPORT_FIELDS.join(', ')}.`,
    });
  }

  private extractField(
    row: Record<string, unknown>,
    field: UnitImportField,
  ): unknown {
    for (const alias of UNIT_IMPORT_COLUMN_ALIASES[field]) {
      const value = row[alias];
      if (value !== undefined && value !== '') {
        return value;
      }
    }
    return undefined;
  }

  private parseRow(raw: Record<string, unknown>): {
    row: ParsedUnitRow | null;
    problems: RowProblem[];
  } {
    const problems: RowProblem[] = [];

    const block = this.asString(this.extractField(raw, 'block'));
    if (!block)
      problems.push({ code: 'blockRequired', message: 'Block is required' });

    const entrance = this.asString(this.extractField(raw, 'entrance'));
    if (!entrance)
      problems.push({
        code: 'entranceRequired',
        message: 'Entrance is required',
      });

    const floor = this.asInt(this.extractField(raw, 'floor'));
    if (floor === null)
      problems.push({
        code: 'floorInvalid',
        message: 'Floor must be a whole number',
      });

    const number = this.asString(this.extractField(raw, 'number'));
    if (!number)
      problems.push({
        code: 'numberRequired',
        message: 'Unit number is required',
      });

    const area = this.asPositiveNumber(this.extractField(raw, 'area'));
    if (area === null)
      problems.push({
        code: 'areaInvalid',
        message: 'Area must be a positive number',
      });

    const price = this.asPositiveNumber(this.extractField(raw, 'price'));
    if (price === null)
      problems.push({
        code: 'priceInvalid',
        message: 'Price must be a positive number',
      });

    let type: UnitType | undefined;
    const typeRaw = this.asString(this.extractField(raw, 'type'));
    if (typeRaw) {
      const normalized =
        UNIT_TYPE_ALIASES[typeRaw.toLowerCase().replace(/ё/g, 'е')] ??
        typeRaw.toUpperCase();
      if (!UNIT_TYPE_VALUES.includes(normalized as UnitType)) {
        problems.push({
          code: 'typeInvalid',
          message: `Type must be one of ${UNIT_TYPE_VALUES.join(', ')}`,
          params: { value: typeRaw },
        });
      } else {
        type = normalized as UnitType;
      }
    }

    let rooms: number | undefined;
    const roomsRaw = this.extractField(raw, 'rooms');
    if (roomsRaw !== undefined) {
      const parsedRooms = this.asInt(roomsRaw);
      if (parsedRooms === null) {
        problems.push({
          code: 'roomsInvalid',
          message: 'Rooms must be a whole number',
        });
      } else {
        rooms = parsedRooms;
      }
    }

    const details = this.parseDetails(raw, problems);

    if (
      problems.length > 0 ||
      !block ||
      !entrance ||
      floor === null ||
      !number ||
      area === null ||
      price === null
    ) {
      return { row: null, problems };
    }

    return {
      row: {
        block,
        entrance,
        floor,
        number,
        area,
        price,
        type,
        rooms,
        details,
      },
      problems: [],
    };
  }

  /** The optional card details of a row; bad values become row problems. */
  private parseDetails(
    raw: Record<string, unknown>,
    problems: RowProblem[],
  ): RowDetails {
    const details: RowDetails = {};
    const key = (text: string) => text.toLowerCase().replace(/ё/g, 'е').trim();

    const finishingRaw = this.asString(this.extractField(raw, 'finishing'));
    if (finishingRaw) {
      const code =
        UNIT_FINISHING_ALIASES[key(finishingRaw)] ?? finishingRaw.toUpperCase();
      if ((Object.values(UnitFinishing) as string[]).includes(code)) {
        details.finishing = code as UnitFinishing;
      } else {
        problems.push({
          code: 'finishingInvalid',
          message: `Finishing must be one of ${Object.values(UnitFinishing).join(', ')}`,
          params: { value: finishingRaw },
        });
      }
    }

    const viewsRaw = this.asString(this.extractField(raw, 'views'));
    if (viewsRaw) {
      const views: UnitView[] = [];
      for (const part of viewsRaw
        .split(/[,;/]+/)
        .map(key)
        .filter(Boolean)) {
        const code = UNIT_VIEW_ALIASES[part] ?? part.toUpperCase();
        if ((Object.values(UnitView) as string[]).includes(code)) {
          if (!views.includes(code as UnitView)) views.push(code as UnitView);
        } else {
          problems.push({
            code: 'viewInvalid',
            message: `View must be one of ${Object.values(UnitView).join(', ')}`,
            params: { value: part },
          });
        }
      }
      details.views = views;
    }

    const ceilingRaw = this.extractField(raw, 'ceilingHeight');
    if (ceilingRaw !== undefined) {
      const height = this.asPositiveNumber(ceilingRaw);
      if (height === null || height < 1 || height > 20) {
        problems.push({
          code: 'ceilingHeightInvalid',
          message: 'Ceiling height must be in metres, e.g. 2.8',
        });
      } else {
        details.ceilingHeight = Math.round(height * 100) / 100;
      }
    }

    const balconyRaw = this.extractField(raw, 'balconyArea');
    if (balconyRaw !== undefined) {
      const balcony = this.asPositiveNumber(balconyRaw);
      if (balcony === null) {
        problems.push({
          code: 'balconyAreaInvalid',
          message: 'Balcony area must be a positive number',
        });
      } else {
        details.balconyArea = Math.round(balcony * 100) / 100;
      }
    }

    const cadastral = this.asString(this.extractField(raw, 'cadastralNumber'));
    if (cadastral) details.cadastralNumber = cadastral.slice(0, 64);

    const layout = this.asString(this.extractField(raw, 'layout'));
    if (layout) details.layout = layout.slice(0, 60);

    return details;
  }

  /**
   * The layout a row names, by name in any case. One the project doesn't
   * have yet is created (its image is added afterwards); a preview only
   * lists it.
   */
  private async layoutIdFor(
    row: ParsedUnitRow,
    projectId: string,
    companyId: string,
    cache: HierarchyCache,
    result: ImportUnitsResult,
  ): Promise<string | undefined> {
    const name = row.details.layout;
    if (!name) return undefined;
    const known = cache.layouts.get(name.toLowerCase());
    if (known) return known;
    if (result.preview) {
      if (
        !result.newLayouts.some((n) => n.toLowerCase() === name.toLowerCase())
      ) {
        result.newLayouts.push(name);
      }
      return undefined;
    }
    const created = await this.prisma.unitLayout.create({
      data: { name, projectId, companyId },
      select: { id: true },
    });
    cache.layouts.set(name.toLowerCase(), created.id);
    return created.id;
  }

  /**
   * What a row changes in an existing unit's details, or null when it
   * changes nothing.
   */
  private async detailsChange(
    row: ParsedUnitRow,
    existing: ExistingUnit,
    projectId: string,
    companyId: string,
    cache: HierarchyCache,
    result: ImportUnitsResult,
  ): Promise<Partial<UnitDetails> | null> {
    const { details } = row;
    const current = existing.details;
    const change: Partial<UnitDetails> = {};

    if (details.finishing && details.finishing !== current.finishing) {
      change.finishing = details.finishing;
    }
    if (
      details.views &&
      [...details.views].sort().join() !== [...current.views].sort().join()
    ) {
      change.views = details.views;
    }
    if (
      details.ceilingHeight !== undefined &&
      details.ceilingHeight !== current.ceilingHeight
    ) {
      change.ceilingHeight = details.ceilingHeight;
    }
    if (
      details.balconyArea !== undefined &&
      details.balconyArea !== current.balconyArea
    ) {
      change.balconyArea = details.balconyArea;
    }
    if (
      details.cadastralNumber &&
      details.cadastralNumber !== current.cadastralNumber
    ) {
      change.cadastralNumber = details.cadastralNumber;
    }
    let newLayoutInPreview = false;
    if (details.layout) {
      const layoutId = await this.layoutIdFor(
        row,
        projectId,
        companyId,
        cache,
        result,
      );
      // In a preview a layout new to the project has no id yet.
      if (layoutId === undefined) newLayoutInPreview = true;
      else if (layoutId !== current.layoutId) change.layoutId = layoutId;
    }

    return Object.keys(change).length > 0 || newLayoutInPreview ? change : null;
  }

  private asString(value: unknown): string | undefined {
    if (
      typeof value !== 'string' &&
      typeof value !== 'number' &&
      typeof value !== 'boolean'
    ) {
      return undefined;
    }
    const trimmed = String(value).trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }

  /**
   * A number as a spreadsheet in Russian or Kyrgyz writes it, too:
   * "45,5" (decimal comma) and "5 200 000" (spaced thousands).
   */
  private asNumber(value: unknown): number {
    if (typeof value === 'number') return value;
    if (typeof value !== 'string') return NaN;
    let text = value.trim().replace(/[\s\u00a0\u202f]/g, '');
    if (text.includes(',') && !text.includes('.')) {
      // One comma with 1–2 digits after it is a decimal comma;
      // otherwise commas group thousands ("5,200,000").
      text = /^-?\d+,\d{1,2}$/.test(text)
        ? text.replace(',', '.')
        : text.replace(/,/g, '');
    } else {
      text = text.replace(/,/g, '');
    }
    return text === '' ? NaN : Number(text);
  }

  private asInt(value: unknown): number | null {
    if (value === undefined || value === null || value === '') return null;
    const num = this.asNumber(value);
    return Number.isInteger(num) ? num : null;
  }

  private asPositiveNumber(value: unknown): number | null {
    if (value === undefined || value === null || value === '') return null;
    const num = this.asNumber(value);
    return Number.isFinite(num) && num > 0 ? num : null;
  }

  private async ensureProjectBelongsToCompany(
    projectId: string,
    companyId: string,
  ) {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, companyId },
      select: { id: true, name: true },
    });

    if (!project) {
      throw new BadRequestException('Project does not belong to your company');
    }

    return project;
  }
}

type HierarchyCache = {
  blocks: Map<string, { id: string }>;
  entrances: Map<string, { id: string }>;
  floors: Map<string, { id: string }>;
  unitNumbersByBlock: Map<string, Set<string>>;
  existingUnits: Map<string, ExistingUnit>;
  // Layout ids by lower-cased name.
  layouts: Map<string, string>;
  nextBlockOrder: number;
  nextEntranceOrder: Map<string, number>;
  nextFloorOrder: Map<string, number>;
};
