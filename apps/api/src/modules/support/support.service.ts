import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, SupportRequestStatus } from '@/generated/prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { AuthUser } from '@/common/types/auth-user.type';
import {
  CreateSupportRequestDto,
  QuerySupportRequestsDto,
  SupportContactsDto,
  SupportFilter,
} from './dto/support.dto';
import { SupportNotifierService } from './support-notifier.service';

const CONTACTS_ID = 'default';

const CONTACTS_SELECT = {
  phone: true,
  whatsapp: true,
  telegram: true,
  email: true,
  hours: true,
} satisfies Prisma.SupportContactsSelect;

const NO_CONTACTS = {
  phone: null,
  whatsapp: null,
  telegram: null,
  email: null,
  hours: null,
};

const REQUEST_SELECT = {
  id: true,
  subject: true,
  status: true,
  awaitingSupport: true,
  lastMessageAt: true,
  createdAt: true,
  company: { select: { id: true, name: true } },
  createdBy: { select: { id: true, fullName: true } },
} satisfies Prisma.SupportRequestSelect;

const FILTERS: Record<SupportFilter, Prisma.SupportRequestWhereInput> = {
  WAITING: { status: SupportRequestStatus.OPEN, awaitingSupport: true },
  ANSWERED: { status: SupportRequestStatus.OPEN, awaitingSupport: false },
  CLOSED: { status: SupportRequestStatus.CLOSED },
};

@Injectable()
export class SupportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifier: SupportNotifierService,
  ) {}

  async getContacts() {
    const contacts = await this.prisma.supportContacts.findUnique({
      where: { id: CONTACTS_ID },
      select: CONTACTS_SELECT,
    });
    return contacts ?? NO_CONTACTS;
  }

  async updateContacts(user: AuthUser, dto: SupportContactsDto) {
    if (!user.isSuperAdmin) {
      throw new ForbiddenException(
        'Only the platform operator can change the support contacts',
      );
    }
    const data = {
      phone: dto.phone ?? null,
      whatsapp: dto.whatsapp ?? null,
      telegram: dto.telegram ?? null,
      email: dto.email ?? null,
      hours: dto.hours ?? null,
    };
    return this.prisma.supportContacts.upsert({
      where: { id: CONTACTS_ID },
      create: { id: CONTACTS_ID, ...data },
      update: data,
      select: CONTACTS_SELECT,
    });
  }

  async list(user: AuthUser, query: QuerySupportRequestsDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: Prisma.SupportRequestWhereInput = {
      AND: [this.scope(user), query.filter ? FILTERS[query.filter] : {}],
    };

    const [items, total] = await Promise.all([
      this.prisma.supportRequest.findMany({
        where,
        select: {
          ...REQUEST_SELECT,
          messages: {
            select: { body: true, fromSupport: true },
            orderBy: { createdAt: 'desc' },
            take: 1,
          },
        },
        orderBy: { lastMessageAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.supportRequest.count({ where }),
    ]);

    return {
      items: items.map(({ messages, ...request }) => ({
        ...request,
        lastMessage: messages[0] ?? null,
      })),
      meta: { page, limit, total, pages: Math.ceil(total / limit) },
    };
  }

  async findOne(user: AuthUser, id: string) {
    const request = await this.prisma.supportRequest.findFirst({
      where: { AND: [this.scope(user), { id }] },
      select: {
        ...REQUEST_SELECT,
        messages: {
          select: {
            id: true,
            body: true,
            fromSupport: true,
            createdAt: true,
            author: { select: { fullName: true } },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!request) throw new NotFoundException('Support request not found');

    return {
      ...request,
      messages: request.messages.map(({ author, ...message }) => ({
        ...message,
        // A company talks to support, not to one of the operator's people.
        authorName:
          message.fromSupport && !user.isSuperAdmin ? null : author.fullName,
      })),
    };
  }

  async create(user: AuthUser, dto: CreateSupportRequestDto) {
    if (!user.companyId) {
      throw new ForbiddenException('User does not belong to a company');
    }

    const { id } = await this.prisma.supportRequest.create({
      data: {
        companyId: user.companyId,
        createdById: user.id,
        subject: dto.subject,
        messages: {
          create: { authorId: user.id, fromSupport: false, body: dto.message },
        },
      },
      select: { id: true },
    });

    await this.notifier.companyWrote(id, user.name, { isNew: true });
    return this.findOne(user, id);
  }

  /** Writing to a closed request opens it again. */
  async reply(user: AuthUser, id: string, body: string) {
    await this.assertVisible(user, id);
    const fromSupport = Boolean(user.isSuperAdmin);

    await this.prisma.supportRequest.update({
      where: { id },
      data: {
        status: SupportRequestStatus.OPEN,
        closedAt: null,
        awaitingSupport: !fromSupport,
        lastMessageAt: new Date(),
        messages: { create: { authorId: user.id, fromSupport, body } },
      },
    });

    if (fromSupport) await this.notifier.supportReplied(id);
    else await this.notifier.companyWrote(id, user.name, { isNew: false });
    return this.findOne(user, id);
  }

  async close(user: AuthUser, id: string) {
    await this.assertVisible(user, id);
    const { count } = await this.prisma.supportRequest.updateMany({
      where: { id, status: SupportRequestStatus.OPEN },
      data: { status: SupportRequestStatus.CLOSED, closedAt: new Date() },
    });
    if (count === 0) {
      throw new ConflictException('This request is already closed');
    }

    if (user.isSuperAdmin) await this.notifier.supportClosed(id);
    return this.findOne(user, id);
  }

  /**
   * The operator sees every company's requests. In a company, whoever sees
   * its settings (its admin) sees all of its requests; anyone else their own.
   */
  private scope(user: AuthUser): Prisma.SupportRequestWhereInput {
    if (user.isSuperAdmin) return { company: { deletedAt: null } };
    if (!user.companyId) {
      throw new ForbiddenException('User does not belong to a company');
    }
    return user.permissions?.includes('company_settings.view')
      ? { companyId: user.companyId }
      : { companyId: user.companyId, createdById: user.id };
  }

  private async assertVisible(user: AuthUser, id: string) {
    const visible = await this.prisma.supportRequest.count({
      where: { AND: [this.scope(user), { id }] },
    });
    if (visible === 0) throw new NotFoundException('Support request not found');
  }
}
