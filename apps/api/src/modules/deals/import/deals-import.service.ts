import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import {
  ActivityAction,
  ActivityType,
  DealStatus,
  FinancingType,
  PaymentMethod,
  PaymentType,
  Prisma,
  UnitStatus,
} from '@/generated/prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { AuthUser } from '@/common/types/auth-user.type';
import { normalizePhone } from '@/common/utils/phone.util';
import { hasPermission } from '@/common/utils/permissions.util';
import { todayAsDate } from '@/common/utils/day-bounds.util';
import { Cell, writeXlsx } from '@/common/utils/spreadsheet.util';
import {
  cellDay,
  cellNumber,
  cellText,
  mapImportColumns,
  readImportRows,
} from '@/common/utils/import-file.util';
import { activityText } from '@/modules/activities/activity-templates';
import { DealNumberService } from '../services/deal-number.service';
import { ReceiptNumberService } from '../services/payments/receipt-number.service';
import { buildScheduleRows } from '../services/payments/schedule-rows';
import { startOfToday } from '../services/payments/overdue-installments';
import {
  DEAL_IMPORT_ALIASES,
  DEAL_IMPORT_FIELDS,
  DEAL_IMPORT_REQUIRED,
  DEAL_SAMPLE_HEADERS,
  DEAL_STATUS_WORDS,
  FINANCING_WORDS,
  PAYMENT_METHOD_WORDS,
  type DealImportField,
} from './deals-import.constants';
import type {
  DealImportErrorCode,
  DealImportWarningCode,
  ImportDealsResult,
} from './deals-import.types';

const MAX_ROWS = 2000;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Importing a deal does in one step what reserving, signing, activating,
 * taking a payment and making a schedule do one by one, so it needs every
 * right those steps need.
 */
export const DEAL_IMPORT_PERMISSIONS = [
  'deals.create',
  'deals.manage',
  'deals.manage_payments',
  'deals.approve_discount',
] as const;

type Problem<C> = { code: C; params?: Record<string, string | number> };

/** A row read from the file, before anything is looked up. */
export type ParsedDealRow = {
  project: string;
  block?: string;
  unit: string;
  phone: string;
  clientName?: string;
  salePrice: Prisma.Decimal;
  status: DealStatus;
  financingType?: FinancingType;
  contractNumber?: string;
  contractDate?: string;
  reservedAt: string;
  paid: Prisma.Decimal;
  paidAt: string;
  paymentMethod: PaymentMethod;
  installments?: number;
  firstPaymentDate?: string;
  intervalMonths: number;
  manager?: string;
  note?: string;
};

type UnitRef = {
  id: string;
  number: string;
  status: UnitStatus;
  price: Prisma.Decimal;
  projectId: string;
  blockId: string;
};

const key = (text: string) =>
  text.trim().toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ');

const asDate = (day: string) => new Date(`${day}T00:00:00.000Z`);

/**
 * Deals from a spreadsheet: sales already made before the company moved to
 * the CRM, with what has been paid so far and the installments still due.
 * Each row books an available unit for a client (found by phone, or created
 * when the file names them), at the status the file gives, with one payment
 * for the amount paid and, for a deal in installments, a schedule for the
 * rest. With `preview` the same checks run and nothing is saved.
 *
 * Unlike the deal forms, an import sends no notifications, makes no tasks
 * and generates no documents: these deals happened before.
 */
@Injectable()
export class DealsImportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly dealNumbers: DealNumberService,
    private readonly receiptNumbers: ReceiptNumberService,
  ) {}

  async importFromFile(
    user: AuthUser,
    file: Express.Multer.File | undefined,
    preview: boolean,
  ): Promise<ImportDealsResult> {
    if (!user.companyId) {
      throw new ForbiddenException('User does not belong to a company');
    }
    const missingRights = DEAL_IMPORT_PERMISSIONS.filter(
      (p) => !hasPermission(user, p),
    );
    if (missingRights.length > 0) {
      throw new ForbiddenException(
        `Importing deals needs these permissions: ${missingRights.join(', ')}.`,
      );
    }
    if (!file) throw new BadRequestException('No file uploaded');
    const companyId = user.companyId;

    const mapped = mapImportColumns(
      await readImportRows(file.buffer),
      DEAL_IMPORT_ALIASES,
      DEAL_IMPORT_REQUIRED,
    );
    if (mapped.missing.length > 0) {
      throw new BadRequestException({
        message: `Missing columns: ${mapped.missing.join(', ')}. Found: ${mapped.found.join(', ') || 'none'}.`,
        code: 'columnsMissing',
        missing: mapped.missing,
        found: mapped.found,
      });
    }
    if (mapped.rows.length > MAX_ROWS) {
      throw new BadRequestException(
        `At most ${MAX_ROWS} deals in one file; split it into parts.`,
      );
    }

    const lookups = await this.loadLookups(user, companyId);
    const today = todayAsDate(user.company?.timezone)
      .toISOString()
      .slice(0, 10);
    const scheduleToday = startOfToday();

    const result: ImportDealsResult = {
      preview,
      created: 0,
      clientsCreated: 0,
      failed: 0,
      errors: [],
      warnings: [],
    };
    const fail = (row: number, problems: Problem<DealImportErrorCode>[]) => {
      result.failed++;
      result.errors.push({ row, codes: problems });
    };
    const unitRows = new Map<string, number>();
    // Phones of clients this file has created (or, in a preview, would):
    // a second row for the same new buyer reuses the first one's client.
    const newClients = new Map<string, string | null>();

    for (let index = 0; index < mapped.rows.length; index++) {
      const rowNumber = index + 2;
      const parsed = parseDealRow(mapped.rows[index], today);
      if (!parsed.row) {
        fail(rowNumber, parsed.problems);
        continue;
      }
      const row = parsed.row;
      const problems: Problem<DealImportErrorCode>[] = [];
      const warnings: Problem<DealImportWarningCode>[] = [];

      const unit = findUnit(lookups, row, problems);
      if (unit) {
        const firstRow = unitRows.get(unit.id);
        if (firstRow) {
          problems.push({
            code: 'unitInFile',
            params: { unit: row.unit, row: firstRow },
          });
        } else if (unit.status !== UnitStatus.AVAILABLE) {
          problems.push({
            code: 'unitNotAvailable',
            params: { unit: row.unit, status: unit.status },
          });
        }
      }

      // Client: a known phone, one this file already created, or a new one.
      const known = lookups.clients.get(row.phone);
      let clientId: string | null = null;
      let clientBranchId: string | null = null;
      let createsClient = false;
      if (known) {
        if (user.isBranchScoped && known.branchId !== user.branchId) {
          problems.push({
            code: 'clientOtherBranch',
            params: { phone: row.phone },
          });
        }
        clientId = known.id;
        clientBranchId = known.branchId;
      } else if (newClients.has(row.phone)) {
        clientId = newClients.get(row.phone) ?? null;
        clientBranchId = lookups.newClientBranchId;
      } else if (!row.clientName) {
        problems.push({ code: 'clientNotFound', params: { phone: row.phone } });
      } else if (!hasPermission(user, 'clients.create')) {
        problems.push({ code: 'clientNotFound', params: { phone: row.phone } });
      } else {
        clientBranchId = lookups.newClientBranchId;
        createsClient = true;
        warnings.push({
          code: 'clientCreated',
          params: { name: row.clientName, phone: row.phone },
        });
      }

      let managerId = user.id;
      if (row.manager) {
        const manager = lookups.managers.get(key(row.manager));
        if (manager) managerId = manager;
        else {
          problems.push({
            code: 'managerNotFound',
            params: { manager: row.manager },
          });
        }
      }

      if (problems.length > 0 || !unit) {
        fail(rowNumber, problems);
        continue;
      }

      // An "in installments" deal with nothing left to pay is complete.
      const remaining = row.salePrice.minus(row.paid);
      let status = row.status;
      if (status === DealStatus.ACTIVE && remaining.lessThanOrEqualTo(0)) {
        status = DealStatus.COMPLETED;
        warnings.push({ code: 'fullyPaidCompleted' });
      }
      const schedule =
        status === DealStatus.ACTIVE && row.installments && row.firstPaymentDate
          ? buildScheduleRows('', {
              remaining,
              installments: row.installments,
              firstDate: asDate(row.firstPaymentDate),
              intervalMonths: row.intervalMonths,
              today: scheduleToday,
            })
          : [];
      if (status === DealStatus.ACTIVE && schedule.length === 0) {
        warnings.push({ code: 'noSchedule' });
      }
      const overdue = schedule.filter((s) => s.status === 'OVERDUE').length;
      if (overdue > 0) {
        warnings.push({
          code: 'overdueInstallments',
          params: { count: overdue },
        });
      }

      if (!preview) {
        try {
          const created = await this.prisma.$transaction((db) =>
            this.writeDeal(db, user, companyId, lookups, {
              row,
              status,
              unit,
              clientId,
              clientBranchId,
              managerId,
              schedule,
            }),
          );
          if (createsClient) newClients.set(row.phone, created.clientId);
        } catch {
          fail(rowNumber, [{ code: 'rowFailed' }]);
          continue;
        }
      } else if (createsClient) {
        newClients.set(row.phone, null);
      }

      unitRows.set(unit.id, rowNumber);
      if (createsClient) result.clientsCreated++;
      if (warnings.length > 0) {
        result.warnings.push({ row: rowNumber, codes: warnings });
      }
      result.created++;
    }

    return result;
  }

  private async loadLookups(user: AuthUser, companyId: string) {
    const [projects, units, clients, users, company] = await Promise.all([
      this.prisma.project.findMany({
        where: { companyId, deletedAt: null },
        select: {
          id: true,
          name: true,
          blocks: {
            where: { deletedAt: null },
            select: { id: true, name: true },
          },
        },
      }),
      this.prisma.unit.findMany({
        where: { deletedAt: null, project: { companyId, deletedAt: null } },
        select: {
          id: true,
          number: true,
          status: true,
          price: true,
          projectId: true,
          blockId: true,
        },
      }),
      this.prisma.client.findMany({
        where: { companyId, deletedAt: null },
        select: { id: true, phone: true, branchId: true },
      }),
      this.prisma.user.findMany({
        where: {
          companyId,
          deletedAt: null,
          isActive: true,
          // As when booking: a branch's people put deals on their own branch.
          ...(user.isBranchScoped ? { branchId: user.branchId } : {}),
        },
        select: { id: true, email: true, fullName: true },
      }),
      this.prisma.company.findUniqueOrThrow({
        where: { id: companyId },
        select: { reservationDefaultDays: true },
      }),
    ]);

    const unitsByProject = new Map<string, UnitRef[]>();
    for (const unit of units) {
      const list = unitsByProject.get(unit.projectId) ?? [];
      list.push(unit);
      unitsByProject.set(unit.projectId, list);
    }
    const managers = new Map<string, string>();
    for (const u of users) {
      managers.set(key(u.email), u.id);
      managers.set(key(u.fullName), u.id);
    }
    return {
      projects: new Map(projects.map((p) => [key(p.name), p])),
      unitsByProject,
      clients: new Map(clients.map((c) => [c.phone, c])),
      managers,
      reservationDefaultDays: company.reservationDefaultDays,
      // BR-B2: a new client belongs to the importer's branch, if any.
      newClientBranchId: user.isBranchScoped ? user.branchId : null,
    };
  }

  private async writeDeal(
    db: Prisma.TransactionClient,
    user: AuthUser,
    companyId: string,
    lookups: { reservationDefaultDays: number },
    input: {
      row: ParsedDealRow;
      status: DealStatus;
      unit: UnitRef;
      clientId: string | null;
      clientBranchId: string | null;
      managerId: string;
      schedule: Prisma.PaymentScheduleCreateManyInput[];
    },
  ) {
    const { row, status, unit, managerId, schedule } = input;

    let clientId = input.clientId;
    if (!clientId) {
      const client = await db.client.create({
        data: {
          companyId,
          branchId: input.clientBranchId,
          fullName: row.clientName ?? row.phone,
          phone: row.phone,
        },
      });
      clientId = client.id;
      await db.activity.create({
        data: {
          companyId,
          userId: user.id,
          clientId,
          action: ActivityAction.CREATED,
          type: ActivityType.CLIENT_CREATED,
          ...activityText('clientImported', { name: client.fullName }),
        },
      });
    }

    // The same exclusive claim as a booking: of two writers only one
    // finds the unit still AVAILABLE.
    const sold = status !== DealStatus.RESERVED;
    const claimed = await db.unit.updateMany({
      where: { id: unit.id, status: UnitStatus.AVAILABLE },
      data: { status: sold ? UnitStatus.SOLD : UnitStatus.RESERVED },
    });
    if (claimed.count === 0) throw new Error('Unit is no longer available');

    // Sold above the list price: that price is what the unit went for.
    const listPrice = Prisma.Decimal.max(unit.price, row.salePrice);
    const discountAmount = listPrice.minus(row.salePrice);
    const discountPercent = listPrice.greaterThan(0)
      ? discountAmount.dividedBy(listPrice).times(100).toDecimalPlaces(2)
      : new Prisma.Decimal(0);
    const reservedAt = asDate(row.reservedAt);

    const deal = await db.deal.create({
      data: {
        companyId,
        dealNumber: await this.dealNumbers.generateDealNumber(db, companyId),
        branchId: input.clientBranchId,
        projectId: unit.projectId,
        unitId: unit.id,
        clientId,
        managerId,
        status,
        financingType: row.financingType,
        listPrice,
        salePrice: row.salePrice,
        discountAmount,
        discountPercent,
        deposit: status === DealStatus.RESERVED ? row.paid : 0,
        reservedAt,
        reservationExpiresAt:
          status === DealStatus.RESERVED
            ? new Date(Date.now() + lookups.reservationDefaultDays * DAY_MS)
            : null,
        reservedById: managerId,
        contractNumber: sold ? row.contractNumber : null,
        contractDate:
          sold && row.contractDate ? asDate(row.contractDate) : null,
        note: row.note,
      },
    });

    if (row.paid.greaterThan(0)) {
      await db.payment.create({
        data: {
          dealId: deal.id,
          userId: user.id,
          amount: row.paid,
          paymentMethod: row.paymentMethod,
          paymentType:
            status === DealStatus.RESERVED ||
            status === DealStatus.CONTRACT_SIGNED
              ? PaymentType.DEPOSIT
              : PaymentType.INSTALLMENT,
          paidAt: asDate(row.paidAt),
          // A set-off brought no money in, so it gets no receipt.
          receiptNumber:
            row.paymentMethod === PaymentMethod.OFFSET
              ? null
              : await this.receiptNumbers.next(db, companyId),
        },
      });
    }

    if (schedule.length > 0) {
      await db.paymentSchedule.createMany({
        data: schedule.map((s) => ({ ...s, dealId: deal.id })),
      });
    }

    await db.activity.create({
      data: {
        companyId,
        userId: user.id,
        dealId: deal.id,
        clientId,
        action: ActivityAction.CREATED_DEAL,
        type: ActivityType.DEAL_CREATED,
        ...activityText('dealImported'),
        metadata: { status, unitId: unit.id, unitNumber: unit.number },
      },
    });
    if (sold) {
      await db.activity.create({
        data: {
          companyId,
          userId: user.id,
          unitId: unit.id,
          action: ActivityAction.CHANGED_UNIT_STATUS,
          type: ActivityType.UNIT_STATUS_CHANGED,
          ...activityText('unitMarkedSold'),
          metadata: { toStatus: UnitStatus.SOLD, dealId: deal.id },
        },
      });
    }

    return { dealId: deal.id, clientId };
  }

  buildSample(lang: string): Promise<Buffer> {
    const language = lang === 'ru' || lang === 'ky' ? lang : 'en';
    const h = DEAL_SAMPLE_HEADERS[language];
    const sample: Partial<Record<DealImportField, Cell>>[] = [
      {
        project: 'ЖК Орион',
        block: 'A',
        unit: '12',
        clientPhone: '0555 123 456',
        clientName: 'Айгерим Токтогулова',
        salePrice: 5200000,
        status: 'Бронь',
        reservedAt: '01.12.2026',
        paid: 100000,
        paymentMethod: 'Наличные',
      },
      {
        project: 'ЖК Орион',
        block: 'A',
        unit: '14',
        clientPhone: '+996 700 654 321',
        clientName: 'Бакыт Асанов',
        salePrice: 6000000,
        status: 'Рассрочка',
        financingType: 'Рассрочка',
        contractNumber: 'ДКП-15',
        contractDate: '15.03.2026',
        paid: 2400000,
        paidAt: '15.03.2026',
        paymentMethod: 'Безнал',
        installments: 12,
        firstPaymentDate: '15.01.2027',
        intervalMonths: 1,
        manager: 'manager@example.com',
      },
      {
        project: 'ЖК Орион',
        block: 'B',
        unit: '3',
        clientPhone: '0777 111 222',
        clientName: 'Нурлан Исаев',
        salePrice: 4800000,
        status: 'Завершена',
        financingType: 'Наличные',
        contractNumber: 'ДКП-9',
        contractDate: '10.02.2026',
        paid: 4800000,
      },
    ];
    const rows: Cell[][] = [
      DEAL_IMPORT_FIELDS.map((f) => h[f]),
      ...sample.map((r) => DEAL_IMPORT_FIELDS.map((f) => r[f] ?? '')),
    ];
    return writeXlsx([{ name: 'Deals', rows }]);
  }
}

function findUnit(
  lookups: {
    projects: Map<
      string,
      { id: string; blocks: { id: string; name: string }[] }
    >;
    unitsByProject: Map<string, UnitRef[]>;
  },
  row: ParsedDealRow,
  problems: Problem<DealImportErrorCode>[],
): UnitRef | undefined {
  const project = lookups.projects.get(key(row.project));
  if (!project) {
    problems.push({
      code: 'projectNotFound',
      params: { project: row.project },
    });
    return undefined;
  }
  let units = (lookups.unitsByProject.get(project.id) ?? []).filter(
    (u) => key(u.number) === key(row.unit),
  );
  if (row.block) {
    const block = project.blocks.find((b) => key(b.name) === key(row.block));
    if (!block) {
      problems.push({ code: 'blockNotFound', params: { block: row.block } });
      return undefined;
    }
    units = units.filter((u) => u.blockId === block.id);
  }
  if (units.length === 0) {
    problems.push({ code: 'unitNotFound', params: { unit: row.unit } });
    return undefined;
  }
  if (units.length > 1) {
    problems.push({ code: 'unitAmbiguous', params: { unit: row.unit } });
    return undefined;
  }
  return units[0];
}

const word = <T>(words: Record<string, T>, cell: Cell | undefined) =>
  words[key(cellText(cell))];

/**
 * Reads one row: required cells, numbers, dates and the words for status,
 * financing and payment method. `today` is the company's calendar day;
 * nothing that has happened may be dated after it.
 */
export function parseDealRow(
  cells: Partial<Record<DealImportField, Cell>>,
  today: string,
): { row?: ParsedDealRow; problems: Problem<DealImportErrorCode>[] } {
  const problems: Problem<DealImportErrorCode>[] = [];

  const project = cellText(cells.project);
  if (!project) problems.push({ code: 'projectRequired' });
  const unit = cellText(cells.unit);
  if (!unit) problems.push({ code: 'unitRequired' });

  const rawPhone = cellText(cells.clientPhone);
  const phone = rawPhone ? normalizePhone(rawPhone) : '';
  if (!rawPhone) problems.push({ code: 'phoneRequired' });
  else if (!/^\+\d{8,15}$/.test(phone)) {
    problems.push({ code: 'phoneInvalid', params: { phone: rawPhone } });
  }

  const price = cellNumber(cells.salePrice);
  if (price === null || price <= 0) {
    problems.push({
      code: 'salePriceInvalid',
      params: { value: cellText(cells.salePrice) },
    });
  }

  const status = word(DEAL_STATUS_WORDS, cells.status);
  if (!status) {
    problems.push({
      code: 'statusInvalid',
      params: { value: cellText(cells.status) },
    });
  }

  let financingType: FinancingType | undefined;
  if (cellText(cells.financingType)) {
    financingType = word(FINANCING_WORDS, cells.financingType);
    if (!financingType) {
      problems.push({
        code: 'financingInvalid',
        params: { value: cellText(cells.financingType) },
      });
    }
  }

  let paymentMethod: PaymentMethod = PaymentMethod.OTHER;
  if (cellText(cells.paymentMethod)) {
    const method = word(PAYMENT_METHOD_WORDS, cells.paymentMethod);
    if (method) paymentMethod = method;
    else {
      problems.push({
        code: 'methodInvalid',
        params: { value: cellText(cells.paymentMethod) },
      });
    }
  }

  // A day that has happened: blank is fine, unreadable or ahead is not.
  const pastDay = (
    field: DealImportField,
    code: DealImportErrorCode,
  ): string | undefined => {
    const text = cellText(cells[field]);
    if (!text) return undefined;
    const day = cellDay(cells[field]);
    if (!day) {
      problems.push({ code, params: { value: text } });
      return undefined;
    }
    if (day > today) {
      problems.push({ code: 'dateInFuture', params: { value: text } });
      return undefined;
    }
    return day;
  };
  const contractDate = pastDay('contractDate', 'contractDateInvalid');
  const reservedAt = pastDay('reservedAt', 'reservedAtInvalid');
  const paidAt = pastDay('paidAt', 'paidAtInvalid');

  const contractNumber = cellText(cells.contractNumber);
  if (
    status &&
    status !== DealStatus.RESERVED &&
    (!contractNumber || !cellText(cells.contractDate))
  ) {
    problems.push({ code: 'contractRequired' });
  }

  let paid = new Prisma.Decimal(0);
  if (cellText(cells.paid)) {
    const value = cellNumber(cells.paid);
    if (value === null || value < 0) {
      problems.push({
        code: 'paidInvalid',
        params: { value: cellText(cells.paid) },
      });
    } else paid = new Prisma.Decimal(value).toDecimalPlaces(2);
  }
  const salePrice = new Prisma.Decimal(price ?? 0).toDecimalPlaces(2);
  if (price !== null && price > 0 && paid.greaterThan(salePrice)) {
    problems.push({ code: 'paidExceedsPrice' });
  }
  if (status === DealStatus.COMPLETED && !paid.equals(salePrice)) {
    problems.push({ code: 'completedNotPaid' });
  }

  let installments: number | undefined;
  if (cellText(cells.installments)) {
    const value = cellNumber(cells.installments);
    if (
      value === null ||
      !Number.isInteger(value) ||
      value < 1 ||
      value > 360
    ) {
      problems.push({
        code: 'installmentsInvalid',
        params: { value: cellText(cells.installments) },
      });
    } else installments = value;
  }
  let intervalMonths = 1;
  if (cellText(cells.intervalMonths)) {
    const value = cellNumber(cells.intervalMonths);
    if (value === null || !Number.isInteger(value) || value < 1 || value > 12) {
      problems.push({
        code: 'intervalInvalid',
        params: { value: cellText(cells.intervalMonths) },
      });
    } else intervalMonths = value;
  }
  let firstPaymentDate: string | undefined;
  if (cellText(cells.firstPaymentDate)) {
    firstPaymentDate = cellDay(cells.firstPaymentDate) ?? undefined;
    if (!firstPaymentDate) {
      problems.push({
        code: 'firstPaymentDateInvalid',
        params: { value: cellText(cells.firstPaymentDate) },
      });
    }
  }
  if (installments) {
    if (status && status !== DealStatus.ACTIVE) {
      problems.push({ code: 'scheduleOnlyActive' });
    } else if (!cellText(cells.firstPaymentDate)) {
      problems.push({ code: 'firstPaymentDateRequired' });
    } else if (price !== null && !salePrice.greaterThan(paid)) {
      problems.push({ code: 'nothingToSchedule' });
    }
  }

  if (problems.length > 0 || !status) return { problems };

  const clientName = cellText(cells.clientName).replace(/\s+/g, ' ');
  const block = cellText(cells.block);
  const manager = cellText(cells.manager);
  const note = cellText(cells.note);
  const reserved = reservedAt ?? contractDate ?? today;
  return {
    problems,
    row: {
      project,
      ...(block ? { block } : {}),
      unit,
      phone,
      ...(clientName.length >= 2 ? { clientName } : {}),
      salePrice,
      status,
      financingType,
      contractNumber: contractNumber || undefined,
      contractDate,
      reservedAt: reserved,
      paid,
      paidAt: paidAt ?? contractDate ?? reserved,
      paymentMethod,
      installments,
      firstPaymentDate,
      intervalMonths,
      ...(manager ? { manager } : {}),
      ...(note ? { note } : {}),
    },
  };
}
