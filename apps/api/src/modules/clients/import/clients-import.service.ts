import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import {
  ActivityAction,
  ActivityType,
  Prisma,
} from '@/generated/prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { AuthUser } from '@/common/types/auth-user.type';
import { normalizePhone } from '@/common/utils/phone.util';
import { hasPermission } from '@/common/utils/permissions.util';
import { Cell, writeXlsx } from '@/common/utils/spreadsheet.util';
import {
  cellDay,
  cellText,
  mapImportColumns,
  readImportRows,
} from '@/common/utils/import-file.util';
import { activityText } from '@/modules/activities/activity-templates';
import {
  CLIENT_IMPORT_ALIASES,
  CLIENT_IMPORT_REQUIRED,
  CLIENT_SAMPLE_HEADERS,
  type ClientImportField,
} from './clients-import.constants';
import type {
  ClientImportErrorCode,
  ImportClientsResult,
} from './clients-import.types';

const MAX_ROWS = 5000;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** What a row would write; optional fields only when the cell had a value. */
type ClientRow = {
  fullName: string;
  phone: string;
  whatsapp?: string;
  email?: string;
  passport?: string;
  pin?: string;
  birthDate?: Date;
  address?: string;
  notes?: string;
};

type Problem = {
  code: ClientImportErrorCode;
  params?: Record<string, string | number>;
};

/** The fields an existing client's card may get filled in from a file. */
const FILLABLE = [
  'whatsapp',
  'email',
  'passport',
  'pin',
  'birthDate',
  'address',
  'notes',
] as const;

/**
 * Clients from a spreadsheet: a sales team moving its list over from Excel
 * or another CRM. Clients are matched by phone, as everywhere else in the
 * company: a known phone is the same person, and the file only fills in
 * what their card leaves blank, never overwriting what someone typed.
 * With `preview` the same checks run and nothing is saved.
 */
@Injectable()
export class ClientsImportService {
  constructor(private readonly prisma: PrismaService) {}

  async importFromFile(
    user: AuthUser,
    file: Express.Multer.File | undefined,
    preview: boolean,
  ): Promise<ImportClientsResult> {
    if (!user.companyId) {
      throw new ForbiddenException('User does not belong to a company');
    }
    if (!file) throw new BadRequestException('No file uploaded');
    const companyId = user.companyId;

    const mapped = mapImportColumns(
      await readImportRows(file.buffer),
      CLIENT_IMPORT_ALIASES,
      CLIENT_IMPORT_REQUIRED,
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
        `At most ${MAX_ROWS} clients in one file; split it into parts.`,
      );
    }

    const existing = new Map(
      (
        await this.prisma.client.findMany({
          where: { companyId, deletedAt: null },
          select: {
            id: true,
            phone: true,
            branchId: true,
            whatsapp: true,
            email: true,
            passport: true,
            pin: true,
            birthDate: true,
            address: true,
            notes: true,
          },
        })
      ).map((c) => [c.phone, c]),
    );
    // Filling in a known client's card is editing it.
    const canEdit = hasPermission(user, 'clients.edit');
    // BR-B2: a new client belongs to the importer's branch, if they have one.
    const branchId = user.isBranchScoped ? user.branchId : null;

    const result: ImportClientsResult = {
      preview,
      created: 0,
      updated: 0,
      unchanged: 0,
      failed: 0,
      errors: [],
    };
    const fail = (row: number, problems: Problem[]) => {
      result.failed++;
      result.errors.push({ row, codes: problems });
    };
    const seen = new Map<string, number>();

    for (let index = 0; index < mapped.rows.length; index++) {
      // Row 1 is the header.
      const rowNumber = index + 2;
      const { row, problems } = parseRow(mapped.rows[index]);
      if (!row) {
        fail(rowNumber, problems);
        continue;
      }
      const firstRow = seen.get(row.phone);
      if (firstRow) {
        fail(rowNumber, [
          {
            code: 'duplicateInFile',
            params: { phone: row.phone, row: firstRow },
          },
        ]);
        continue;
      }
      seen.set(row.phone, rowNumber);

      const known = existing.get(row.phone);
      if (known) {
        if (user.isBranchScoped && known.branchId !== user.branchId) {
          fail(rowNumber, [
            { code: 'otherBranch', params: { phone: row.phone } },
          ]);
          continue;
        }
        const fill: Prisma.ClientUpdateInput = {};
        for (const field of canEdit ? FILLABLE : []) {
          const value = row[field];
          const current = known[field];
          if (
            value !== undefined &&
            (current === null ||
              (typeof current === 'string' && !current.trim()))
          ) {
            (fill as Record<string, unknown>)[field] = value;
          }
        }
        if (Object.keys(fill).length === 0) {
          result.unchanged++;
          continue;
        }
        if (!preview) {
          try {
            await this.prisma.client.update({
              where: { id: known.id },
              data: fill,
            });
          } catch {
            fail(rowNumber, [{ code: 'rowFailed' }]);
            continue;
          }
        }
        result.updated++;
        continue;
      }

      if (!preview) {
        try {
          await this.prisma.$transaction(async (db) => {
            const created = await db.client.create({
              data: { ...row, companyId, branchId },
            });
            await db.activity.create({
              data: {
                companyId,
                userId: user.id,
                clientId: created.id,
                action: ActivityAction.CREATED,
                type: ActivityType.CLIENT_CREATED,
                ...activityText('clientImported', { name: created.fullName }),
              },
            });
          });
        } catch {
          fail(rowNumber, [{ code: 'rowFailed' }]);
          continue;
        }
      }
      result.created++;
    }

    return result;
  }

  buildSample(lang: string): Promise<Buffer> {
    const language = lang === 'ru' || lang === 'ky' ? lang : 'en';
    const h = CLIENT_SAMPLE_HEADERS[language];
    const fields: ClientImportField[] = [
      'fullName',
      'phone',
      'whatsapp',
      'email',
      'passport',
      'pin',
      'birthDate',
      'address',
      'notes',
    ];
    const rows: Cell[][] = [
      fields.map((f) => h[f]),
      [
        'Айгерим Токтогулова',
        '0555 123 456',
        '',
        'aigerim@example.com',
        'AN1234567',
        '21234567890123',
        '12.03.1990',
        'Бишкек, ул. Токтогула 12',
        '',
      ],
      ['Бакыт Асанов', '+996 700 654 321', '', '', '', '', '', '', ''],
    ];
    return writeXlsx([{ name: 'Clients', rows }]);
  }
}

function parseRow(cells: Partial<Record<ClientImportField, Cell>>): {
  row?: ClientRow;
  problems: Problem[];
} {
  const problems: Problem[] = [];
  const fullName = cellText(cells.fullName).replace(/\s+/g, ' ');
  if (fullName.length < 2) problems.push({ code: 'fullNameRequired' });

  const rawPhone = cellText(cells.phone);
  const phone = rawPhone ? normalizePhone(rawPhone) : '';
  if (!rawPhone) problems.push({ code: 'phoneRequired' });
  else if (!/^\+\d{8,15}$/.test(phone)) {
    problems.push({ code: 'phoneInvalid', params: { phone: rawPhone } });
  }

  const row: ClientRow = { fullName, phone };
  const whatsapp = cellText(cells.whatsapp);
  if (whatsapp) row.whatsapp = normalizePhone(whatsapp);
  const email = cellText(cells.email);
  if (email) {
    if (EMAIL.test(email)) row.email = email.toLowerCase();
    else problems.push({ code: 'emailInvalid', params: { email } });
  }
  const passport = cellText(cells.passport).replace(/\s+/g, '');
  if (passport) row.passport = passport.toUpperCase();
  // A PIN read from .xlsx may arrive as a number; 14 digits either way.
  const pin = cellText(cells.pin).replace(/\s+/g, '');
  if (pin) {
    if (/^\d{14}$/.test(pin)) row.pin = pin;
    else problems.push({ code: 'pinInvalid', params: { pin } });
  }
  if (cellText(cells.birthDate)) {
    const day = cellDay(cells.birthDate);
    if (day && day <= new Date().toISOString().slice(0, 10)) {
      row.birthDate = new Date(`${day}T00:00:00.000Z`);
    } else {
      problems.push({
        code: 'birthDateInvalid',
        params: { value: cellText(cells.birthDate) },
      });
    }
  }
  const address = cellText(cells.address);
  if (address) row.address = address;
  const notes = cellText(cells.notes);
  if (notes) row.notes = notes;

  return problems.length > 0 ? { problems } : { row, problems };
}
