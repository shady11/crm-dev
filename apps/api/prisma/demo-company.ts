/**
 * Fills a demo server with one believable tenant:
 *
 *   npx tsx prisma/demo-company.ts
 *
 * The developer, its two projects, their addresses, floors, number of flats,
 * flat sizes, prices and payment terms are public facts about "Авангард
 * Стиль" (elitka.kg, December 2026). Everything else is invented: staff,
 * clients, leads, deals, payments, and which flats are sold. Their phone
 * numbers use the unassigned 000 prefix and their emails example.com, so no
 * reminder can reach a person.
 *
 * It only adds rows, in one transaction, and does nothing if the company is
 * already there. The staff accounts get random passwords nobody knows: a
 * platform admin opens them with "sign in as", or resets a password.
 */
import 'dotenv/config';
import { randomBytes, randomUUID } from 'node:crypto';
import * as bcrypt from 'bcrypt';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  ActivityAction,
  ActivityType,
  DealStatus,
  DiscountApprovalStatus,
  FinancingType,
  LeadLostReason,
  LeadStatus,
  PaymentMethod,
  PaymentScheduleStatus,
  PaymentType,
  Prisma,
  PrismaClient,
  ProjectStatus,
  TaskPriority,
  TaskStatus,
  TaskType,
  UnitStatus,
  UnitType,
  UnitView,
} from '@/generated/prisma/client';
import { activityText } from '@/modules/activities/activity-templates';

const COMPANY_NAME = 'Авангард Стиль';
const DAY = 24 * 60 * 60 * 1000;
const now = new Date();

// --- Helpers ---------------------------------------------------------------

// mulberry32: the same data on every run.
let state = 20261227;
function random(): number {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const int = (min: number, max: number) =>
  min + Math.floor(random() * (max - min + 1));
const chance = (p: number) => random() < p;
const pick = <T>(items: readonly T[]): T => items[int(0, items.length - 1)];

function shuffle<T>(items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = int(0, i);
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

/** A moment in Bishkek office hours, `days` ago (negative: ahead). */
function officeTime(days: number): Date {
  const date = new Date(now.getTime() - days * DAY);
  date.setUTCHours(int(3, 11), int(0, 59), 0, 0);
  return days >= 0 && date > now ? new Date(now.getTime() - 60_000) : date;
}

/** Midnight in Bishkek of the day `months` after `from`. */
function dueDate(from: Date, months: number): Date {
  const local = new Date(from.getTime() + 6 * 60 * 60 * 1000);
  const day = Math.min(local.getUTCDate(), 28);
  return new Date(
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + months, day) -
      6 * 60 * 60 * 1000,
  );
}

const round = (value: number, step: number) => Math.round(value / step) * step;

const MEN = [
  'Азамат',
  'Нурлан',
  'Бакыт',
  'Талант',
  'Эрмек',
  'Улан',
  'Канат',
  'Мирлан',
  'Руслан',
  'Данияр',
  'Эльдар',
  'Тимур',
  'Жаныбек',
  'Максат',
  'Чынгыз',
  'Бекзат',
];
const WOMEN = [
  'Айдана',
  'Чолпон',
  'Гульнара',
  'Зарина',
  'Айзада',
  'Назира',
  'Эльвира',
  'Динара',
  'Мээрим',
  'Айгерим',
  'Жылдыз',
  'Нургуль',
  'Асель',
  'Бермет',
  'Сабина',
  'Каныкей',
];
// Men's form; women's adds "а".
const SURNAMES = [
  'Жумабеков',
  'Садыков',
  'Токтогулов',
  'Исаев',
  'Молдалиев',
  'Кадыров',
  'Асанов',
  'Ташиев',
  'Орозов',
  'Джумалиев',
  'Кыдыров',
  'Султанов',
  'Рысбеков',
  'Маматов',
  'Тургунбаев',
  'Алиев',
  'Осмонов',
  'Бейшеналиев',
  'Абдыкадыров',
  'Сыдыков',
  'Эсенов',
  'Байтемиров',
  'Калыков',
  'Мусаев',
];

const usedNames = new Set<string>();
function person(): string {
  for (;;) {
    const woman = chance(0.5);
    const surname = pick(SURNAMES);
    const name = woman
      ? `${surname}а ${pick(WOMEN)}`
      : `${surname} ${pick(MEN)}`;
    if (!usedNames.has(name)) {
      usedNames.add(name);
      return name;
    }
  }
}

let phoneCounter = 100_000;
const phone = () =>
  `+996000${String((phoneCounter += int(3, 400))).padStart(6, '0')}`;

// --- Projects (public facts) -----------------------------------------------

type Layout = { rooms: number; area: number };
type Slot = Layout & { views: UnitView[] };

const LEGENDA_1A: Slot = { rooms: 1, area: 57.23, views: [UnitView.COURTYARD] };
const LEGENDA_1B: Slot = { rooms: 1, area: 63, views: [UnitView.CITY] };
const LEGENDA_2A: Slot = { rooms: 2, area: 68, views: [UnitView.COURTYARD] };
const LEGENDA_2B: Slot = {
  rooms: 2,
  area: 96.5,
  views: [UnitView.MOUNTAINS, UnitView.CITY],
};
const LEGENDA_3A: Slot = {
  rooms: 3,
  area: 124,
  views: [UnitView.MOUNTAINS, UnitView.COURTYARD],
};
const LEGENDA_3B: Slot = {
  rooms: 3,
  area: 152,
  views: [UnitView.MOUNTAINS, UnitView.CITY],
};
const LEGENDA_4: Slot = {
  rooms: 4,
  area: 166,
  views: [UnitView.MOUNTAINS, UnitView.CITY],
};
const PANORAMA_2: Slot = { rooms: 2, area: 69.3, views: [UnitView.COURTYARD] };
const PANORAMA_3: Slot = {
  rooms: 3,
  area: 120,
  views: [UnitView.MOUNTAINS, UnitView.PARK],
};

type BlockPlan = { name: string; floors: Map<number, Slot[]> };

/** 12 blocks of 21 to 25 floors, 1,042 flats, the first floor non-residential. */
function legendaBlocks(): BlockPlan[] {
  const heights = [21, 22, 23, 24, 25, 23, 22, 23, 24, 21, 22, 22];
  return heights.map((height, index) => {
    const floors = new Map<number, Slot[]>();
    for (let floor = 2; floor <= height; floor++) {
      const top = floor === height;
      const slots = top
        ? [LEGENDA_1A, LEGENDA_2A, LEGENDA_3B, LEGENDA_4]
        : index % 2 === 0
          ? [LEGENDA_1A, LEGENDA_2A, LEGENDA_2B, LEGENDA_3A]
          : [LEGENDA_1B, LEGENDA_1A, LEGENDA_2B, LEGENDA_3A];
      floors.set(floor, top && index < 2 ? [LEGENDA_1B, ...slots] : slots);
    }
    return { name: String(index + 1).padStart(2, '0'), floors };
  });
}

/** 13 three-floor blocks, 151 flats. */
function panoramaBlocks(): BlockPlan[] {
  return Array.from({ length: 13 }, (_, index) => {
    const floors = new Map<number, Slot[]>();
    for (let floor = 1; floor <= 3; floor++) {
      const slots = [PANORAMA_2, PANORAMA_3, PANORAMA_3, PANORAMA_2];
      floors.set(floor, floor === 3 && index < 5 ? slots.slice(1) : slots);
    }
    return { name: String(index + 1).padStart(2, '0'), floors };
  });
}

const PROJECTS = [
  {
    code: 'ЛГ',
    name: 'ЖК «Легенда»',
    address: 'г. Бишкек, пр. Манаса, 48',
    handover: new Date('2029-09-30'),
    blocks: legendaBlocks(),
    // From $1,900 per m², 166,155 KGS.
    price: (slot: Slot, floor: number) =>
      slot.area * 166_155 * (1 + Math.floor(floor / 5) * 0.01),
    ceiling: null as number | null,
    // Sales started with construction, June 2025.
    salesDays: 540,
    deals: 145,
    terms: [12, 18, 24, 33],
  },
  {
    code: 'ПП',
    name: 'Клубный комплекс «Панорама Парк»',
    address: 'г. Бишкек, ул. Институт сейсмостойкого строительства, 11',
    handover: new Date('2026-09-30'),
    blocks: panoramaBlocks(),
    // Flats were listed at 192,390 KGS per m² in August 2026.
    price: (slot: Slot) => slot.area * 192_390,
    ceiling: 3.3,
    // Construction started in June 2024.
    salesDays: 900,
    deals: 92,
    terms: [6, 12, 18],
  },
];

type UnitRow = Prisma.UnitCreateManyInput & { id: string; price: number };

// --- The data --------------------------------------------------------------

async function build(db: Prisma.TransactionClient) {
  const role = async (where: Prisma.RoleWhereInput) =>
    (await db.role.findFirstOrThrow({ where: { companyId: null, ...where } }))
      .id;
  const roles = {
    admin: await role({ isDefaultCompanyAdmin: true }),
    head: await role({ name: 'Sales Head' }),
    manager: await role({ name: 'Sales Manager' }),
    finance: await role({ name: 'Finance' }),
  };

  const company = await db.company.create({
    data: {
      name: COMPANY_NAME,
      phone: '+996997007007',
      address: 'г. Бишкек, ул. Токтогула, 125/1, БЦ «Avangard», 1 этаж',
      currency: 'KGS',
      locale: 'ru-RU',
      timezone: 'Asia/Bishkek',
      legalName: 'ОсОО «Строительная компания «Авангард стиль»',
      // Printed on contracts, so plainly not the real ones.
      taxId: '00000000000000',
      signatoryName: 'ДЕМО Подписант',
      signatoryTitle: 'Генеральный директор',
      bankName: 'ДЕМО-банк',
      bankAccount: '0000000000000000',
      bankBic: '000000',
    },
  });
  const companyId = company.id;

  // --- Offices and staff ---
  const passwordHash = await bcrypt.hash(randomBytes(32).toString('hex'), 10);
  const addUser = async (
    login: string,
    roleId: string,
    branchId: string | null,
    fullName = person(),
  ) =>
    db.user.create({
      data: {
        fullName,
        email: `${login}@avangard-demo.example.com`,
        phone: phone(),
        passwordHash,
        roleId,
        branchId,
        companyId,
      },
    });

  const admin = await addUser('admin', roles.admin, null);
  const finance = await addUser('finance', roles.finance, null);

  const offices = [
    { name: 'Центральный офис', address: 'ул. Токтогула, 125/1' },
    { name: 'Офис продаж «Легенда»', address: 'пр. Манаса, 48' },
  ];
  type User = Awaited<ReturnType<typeof addUser>>;
  const teams: { branchId: string; head: User; managers: User[] }[] = [];
  for (const [index, office] of offices.entries()) {
    const branch = await db.branch.create({
      data: { ...office, companyId, city: 'Бишкек', phone: '+996997007007' },
    });
    const n = index + 1;
    const head = await addUser(`head${n}`, roles.head, branch.id);
    const managers: User[] = [];
    for (let m = 1; m <= 3; m++) {
      managers.push(await addUser(`manager${n}${m}`, roles.manager, branch.id));
    }
    teams.push({ branchId: branch.id, head, managers });
  }

  // --- Projects ---
  const inventory: {
    project: (typeof PROJECTS)[number];
    projectId: string;
    units: UnitRow[];
  }[] = [];
  const unitRows: UnitRow[] = [];

  for (const project of PROJECTS) {
    const { id: projectId } = await db.project.create({
      data: {
        name: project.name,
        address: project.address,
        status: ProjectStatus.ACTIVE,
        handoverDate: project.handover,
        companyId,
        createdAt: officeTime(project.salesDays + 5),
      },
    });

    const layoutIds = new Map<Slot, string>();
    const units: UnitRow[] = [];

    for (const [index, plan] of project.blocks.entries()) {
      const blockUnits = [...plan.floors.values()].flat().length;
      const block = await db.block.create({
        data: {
          name: plan.name,
          order: index + 1,
          projectId,
          completionDate: project.handover,
          entrancesCount: 1,
          floorsCount: Math.max(...plan.floors.keys()),
          unitsCount: blockUnits,
        },
      });
      const entrance = await db.entrance.create({
        data: { name: '1', order: 1, projectId, blockId: block.id },
      });
      const floors = [...plan.floors.keys()].map((number) => ({
        id: randomUUID(),
        number,
        order: number,
        projectId,
        blockId: block.id,
        entranceId: entrance.id,
      }));
      await db.floor.createMany({ data: floors });

      for (const floor of floors) {
        for (const [i, slot] of (
          plan.floors.get(floor.number) ?? []
        ).entries()) {
          if (!layoutIds.has(slot)) {
            const layout = await db.unitLayout.create({
              data: {
                name: `${slot.rooms}-комн., ${String(slot.area).replace('.', ',')} м²`,
                projectId,
                companyId,
              },
            });
            layoutIds.set(slot, layout.id);
          }
          const price = round(project.price(slot, floor.number), 1000);
          units.push({
            id: randomUUID(),
            number: `${floor.number}${String(i + 1).padStart(2, '0')}`,
            type: UnitType.APARTMENT,
            status: UnitStatus.AVAILABLE,
            rooms: slot.rooms,
            area: slot.area,
            price,
            pricePerSqm: round(price / slot.area, 0.01).toFixed(2),
            views: slot.views,
            ceilingHeight: project.ceiling,
            layoutId: layoutIds.get(slot),
            projectId,
            blockId: block.id,
            entranceId: entrance.id,
            floorId: floor.id,
          });
        }
      }
    }
    unitRows.push(...units);
    inventory.push({ project, projectId, units });
  }

  // --- Deals ---
  const clients: Prisma.ClientCreateManyInput[] = [];
  const leads: Prisma.LeadCreateManyInput[] = [];
  const deals: (Prisma.DealCreateManyInput & {
    id: string;
    createdAt: Date;
  })[] = [];
  const schedules: Prisma.PaymentScheduleCreateManyInput[] = [];
  const payments: (Prisma.PaymentCreateManyInput & { createdAt: Date })[] = [];
  const activities: Prisma.ActivityCreateManyInput[] = [];
  const sources = [
    'Instagram',
    'Instagram',
    'Website',
    'WhatsApp',
    'Phone',
    'Referral',
    'Walk-in',
    'Facebook',
  ];

  const addClient = (branchId: string, createdAt: Date) => {
    const id = randomUUID();
    const fullName = person();
    const number = phone();
    clients.push({
      id,
      fullName,
      phone: number,
      whatsapp: number,
      email: `client${clients.length + 1}@example.com`,
      passport: `ID${int(1_000_000, 9_999_999)}`,
      pin: `${int(1, 2)}${String(int(1, 28)).padStart(2, '0')}${String(int(1, 12)).padStart(2, '0')}${int(1965, 2001)}${int(10_000, 99_999)}`,
      address: 'г. Бишкек',
      companyId,
      branchId,
      createdAt,
    });
    return { id, fullName, phone: number };
  };

  let overdueLeft = 9;

  for (const { project, projectId, units } of inventory) {
    const chosen = shuffle([...units]).slice(0, project.deals);

    for (const [index, unit] of chosen.entries()) {
      const team = pick(teams);
      const manager = pick(team.managers);
      // The first few are fresh reservations and contracts, the rest are
      // spread over the sales period, more of them recent.
      const fresh = index < (project.code === 'ЛГ' ? 8 : 3);
      const signedNow = !fresh && index < (project.code === 'ЛГ' ? 14 : 5);
      const ageDays = fresh
        ? int(0, 4)
        : signedNow
          ? int(7, 20)
          : Math.floor(25 + (project.salesDays - 25) * random() ** 1.35);
      const reservedAt = officeTime(ageDays);
      const contractAt = officeTime(Math.max(ageDays - int(2, 5), 0));

      const roll = random();
      const financing =
        roll < 0.72
          ? FinancingType.INSTALLMENT
          : roll < 0.88
            ? FinancingType.MORTGAGE
            : FinancingType.CASH;
      const term = pick(project.terms);
      const firstDue = dueDate(contractAt, 1);
      const lastDue = dueDate(contractAt, term);

      let status: DealStatus;
      if (fresh) status = DealStatus.RESERVED;
      else if (signedNow) status = DealStatus.CONTRACT_SIGNED;
      else if (chance(0.05)) status = DealStatus.CANCELLED;
      else if (chance(0.03)) status = DealStatus.EXPIRED;
      else if (financing !== FinancingType.INSTALLMENT || lastDue < now)
        status = DealStatus.COMPLETED;
      else status = DealStatus.ACTIVE;

      const signed =
        status === DealStatus.CONTRACT_SIGNED ||
        status === DealStatus.ACTIVE ||
        status === DealStatus.COMPLETED;
      const listPrice = unit.price;
      // The newest reservation waits for a discount decision.
      const pendingDiscount = fresh && index === 0;
      const discountPercent = !pendingDiscount && chance(0.18) ? int(2, 5) : 0;
      const salePrice = round(listPrice * (1 - discountPercent / 100), 1000);
      const deposit = status === DealStatus.EXPIRED ? 0 : 50_000;

      const client = addClient(team.branchId, reservedAt);
      const dealId = randomUUID();

      if (status === DealStatus.RESERVED) unit.status = UnitStatus.RESERVED;
      else if (signed) unit.status = UnitStatus.SOLD;

      const handedOver =
        project.handover < now &&
        status === DealStatus.COMPLETED &&
        chance(0.6);

      deals.push({
        id: dealId,
        companyId,
        projectId,
        unitId: unit.id,
        clientId: client.id,
        managerId: manager.id,
        branchId: team.branchId,
        dealNumber: '',
        status,
        financingType: financing,
        listPrice,
        salePrice,
        ...(discountPercent
          ? {
              discountPercent,
              discountAmount: listPrice - salePrice,
              discountApprovalStatus: DiscountApprovalStatus.APPROVED,
              discountApprovedById: team.head.id,
              discountApprovedAt: reservedAt,
            }
          : {}),
        ...(pendingDiscount
          ? {
              discountApprovalStatus: DiscountApprovalStatus.PENDING,
              requestedDiscountPercent: 7,
              requestedDiscountAmount: round(listPrice * 0.07, 1000),
            }
          : {}),
        deposit,
        reservedAt,
        reservedById: manager.id,
        reservationExpiresAt:
          status === DealStatus.RESERVED
            ? new Date(reservedAt.getTime() + 7 * DAY)
            : null,
        contractDate: signed ? contractAt : null,
        // Set below, once the deals are in date order.
        contractNumber: signed ? project.code : null,
        cancelledAt: status === DealStatus.CANCELLED ? contractAt : null,
        cancelReason:
          status === DealStatus.CANCELLED ? 'Клиент передумал' : null,
        ...(handedOver
          ? { handedOverAt: officeTime(int(3, 80)), handedOverById: manager.id }
          : {}),
        createdAt: reservedAt,
      });

      // Recent buyers also show in the lead funnel.
      if (ageDays < 200) {
        const leadAt = officeTime(ageDays + int(3, 25));
        leads.push({
          id: randomUUID(),
          fullName: client.fullName,
          phone: client.phone,
          source: pick(sources),
          status: LeadStatus.CONVERTED,
          budget: round(salePrice, 100_000),
          rooms: unit.rooms,
          preferredProjectId: projectId,
          financingType: financing,
          companyId,
          branchId: team.branchId,
          createdById: manager.id,
          managerId: manager.id,
          clientId: client.id,
          assignedAt: leadAt,
          lastContactAt: reservedAt,
          createdAt: leadAt,
        });
      }

      const log = (
        action: ActivityAction,
        type: ActivityType,
        text: { title: string; templateKey: string },
        createdAt: Date,
        userId = manager.id,
      ) =>
        activities.push({
          action,
          type,
          ...text,
          companyId,
          userId,
          dealId,
          clientId: client.id,
          createdAt,
        });

      log(
        ActivityAction.RESERVED_UNIT,
        ActivityType.UNIT_RESERVED,
        activityText('unitReserved'),
        reservedAt,
      );
      if (signed) {
        log(
          ActivityAction.CHANGED_DEAL_STATUS,
          ActivityType.CONTRACT_SIGNED,
          activityText('contractSigned'),
          contractAt,
        );
      }

      const pay = (amount: number, type: PaymentType, paidAt: Date) => {
        const refund = type === PaymentType.REFUND;
        payments.push({
          id: randomUUID(),
          dealId,
          userId: refund ? finance.id : manager.id,
          amount: refund ? -amount : amount,
          paymentMethod:
            refund || amount > 1_000_000
              ? PaymentMethod.BANK_TRANSFER
              : pick([
                  PaymentMethod.MBANK,
                  PaymentMethod.MBANK,
                  PaymentMethod.OPTIMA,
                  PaymentMethod.CASH,
                  PaymentMethod.BANK_TRANSFER,
                ]),
          paymentType: type,
          paidAt,
          createdAt: paidAt,
        });
        log(
          ActivityAction.RECEIVED_PAYMENT,
          refund
            ? ActivityType.PAYMENT_REFUNDED
            : ActivityType.PAYMENT_RECEIVED,
          refund
            ? activityText('refundIssued')
            : activityText('paymentReceived'),
          paidAt,
          refund ? finance.id : manager.id,
        );
      };

      if (deposit) pay(deposit, PaymentType.DEPOSIT, reservedAt);
      if (status === DealStatus.CANCELLED) {
        pay(deposit, PaymentType.REFUND, contractAt);
      }
      if (!signed) continue;

      // At least 30% down.
      const down = round(salePrice * pick([0.3, 0.3, 0.4, 0.5]), 1000);
      if (status === DealStatus.CONTRACT_SIGNED) {
        if (index % 2 === 0) {
          pay(down - deposit, PaymentType.INSTALLMENT, contractAt);
        }
        continue;
      }
      pay(down - deposit, PaymentType.INSTALLMENT, contractAt);

      const count = financing === FinancingType.INSTALLMENT ? term : 1;
      const rest = salePrice - down;
      const share = Math.floor(rest / count);
      const dues = Array.from({ length: count }, (_, i): Date =>
        i === 0 ? firstDue : dueDate(contractAt, i + 1),
      );
      const due = dues.filter((date) => date.getTime() + DAY < now.getTime());
      // A few buyers are behind on their last one or two installments.
      const behind =
        status === DealStatus.ACTIVE && due.length > 3 && overdueLeft > 0
          ? int(1, 2)
          : 0;
      if (behind) overdueLeft -= 1;
      const paidCount =
        status === DealStatus.COMPLETED ? count : due.length - behind;

      for (const [i, date] of dues.entries()) {
        const amount = i === count - 1 ? rest - share * (count - 1) : share;
        const paid = i < paidCount;
        const partial =
          behind > 0 && i === paidCount && overdueLeft % 3 === 0
            ? round(amount * 0.4, 1000)
            : 0;
        schedules.push({
          dealId,
          dueDate: date,
          amount,
          paidAmount: paid ? amount : partial,
          status: paid
            ? PaymentScheduleStatus.PAID
            : i < due.length
              ? PaymentScheduleStatus.OVERDUE
              : PaymentScheduleStatus.PENDING,
          order: i + 1,
        });
        if (!paid && !partial) continue;
        // Usually paid in the last days before the due date.
        const early = new Date(date.getTime() - int(0, 3) * DAY);
        early.setUTCHours(int(3, 11), int(0, 59), 0, 0);
        pay(
          paid ? amount : partial,
          paid && i === count - 1 ? PaymentType.FINAL : PaymentType.INSTALLMENT,
          early < now ? (early > contractAt ? early : contractAt) : contractAt,
        );
      }
    }
  }

  // Deal, contract and receipt numbers run in date order within a year.
  const year = (date: Date) =>
    new Date(date.getTime() + 6 * 60 * 60 * 1000).getUTCFullYear();
  const counter = () => {
    const counts = new Map<number, number>();
    const next = (y: number) => {
      counts.set(y, (counts.get(y) ?? 0) + 1);
      return String(counts.get(y)).padStart(4, '0');
    };
    return { counts, next };
  };
  const byDate = (a: { createdAt: Date }, b: { createdAt: Date }) =>
    a.createdAt.getTime() - b.createdAt.getTime();

  const dealNumbers = counter();
  for (const deal of deals.sort(byDate)) {
    const y = year(deal.createdAt);
    const sequence = dealNumbers.next(y);
    deal.dealNumber = `D-${y}-${sequence}`;
    if (deal.contractNumber) {
      deal.contractNumber = `${deal.contractNumber}-${y}/${sequence}`;
    }
  }
  const receiptNumbers = counter();
  for (const payment of payments.sort(byDate)) {
    if (payment.paymentType === PaymentType.REFUND) continue;
    const y = year(payment.createdAt);
    payment.receiptNumber = `R-${y}-${receiptNumbers.next(y)}`;
  }

  // --- Open and lost leads ---
  const comments = [
    'Ищет квартиру для семьи, важен вид на горы',
    'Интересует рассрочка на 33 месяца',
    'Хочет посмотреть квартиру на выходных',
    'Сравнивает с другими ЖК в центре',
    'Покупает для родителей, нужен невысокий этаж',
    'Инвестиция, рассматривает две квартиры',
    'Просил прислать планировки в WhatsApp',
  ];
  const openStatuses = [
    ...Array<LeadStatus>(14).fill(LeadStatus.NEW),
    ...Array<LeadStatus>(16).fill(LeadStatus.CONTACTED),
    ...Array<LeadStatus>(12).fill(LeadStatus.QUALIFIED),
    ...Array<LeadStatus>(10).fill(LeadStatus.MEETING),
    ...Array<LeadStatus>(7).fill(LeadStatus.NEGOTIATION),
    ...Array<LeadStatus>(26).fill(LeadStatus.LOST),
  ];
  const openLeads: { id: string; managerId: string; branchId: string }[] = [];

  for (const status of openStatuses) {
    const team = pick(teams);
    const manager = pick(team.managers);
    const lost = status === LeadStatus.LOST;
    const fresh = status === LeadStatus.NEW;
    const age = fresh ? int(0, 3) : lost ? int(10, 170) : int(4, 45);
    const createdAt = officeTime(age);
    const lastContactAt = fresh ? null : officeTime(int(0, Math.min(age, 6)));
    const legenda = chance(0.75);
    const id = randomUUID();
    const fullName = person();
    leads.push({
      id,
      fullName,
      phone: phone(),
      source: pick(sources),
      status,
      comment: pick(comments),
      companyId,
      branchId: team.branchId,
      createdById: manager.id,
      managerId: manager.id,
      assignedAt: createdAt,
      lastContactAt: lost ? createdAt : lastContactAt,
      nextContactAt: lost ? null : officeTime(-int(fresh ? 0 : -1, 5)),
      ...(fresh && chance(0.5)
        ? {}
        : {
            rooms: legenda ? int(1, 4) : int(2, 3),
            budget: int(90, 260) * 100_000,
            preferredProjectId: inventory[legenda ? 0 : 1].projectId,
            financingType: pick([
              FinancingType.INSTALLMENT,
              FinancingType.INSTALLMENT,
              FinancingType.MORTGAGE,
              FinancingType.CASH,
            ]),
          }),
      ...(lost
        ? {
            lostReason: pick([
              LeadLostReason.PRICE,
              LeadLostReason.PRICE,
              LeadLostReason.COMPETITOR,
              LeadLostReason.LOCATION,
              LeadLostReason.FINANCING,
              LeadLostReason.POSTPONED,
              LeadLostReason.UNREACHABLE,
            ]),
            lostAt: officeTime(int(0, age)),
          }
        : {}),
      createdAt,
    });
    if (!lost)
      openLeads.push({ id, managerId: manager.id, branchId: team.branchId });
    activities.push({
      action: ActivityAction.CREATED,
      type: ActivityType.LEAD_CREATED,
      ...activityText('leadCreated', { name: fullName }),
      companyId,
      userId: manager.id,
      leadId: id,
      createdAt,
    });
  }

  // --- Tasks ---
  const leadTasks: [string, TaskType][] = [
    ['Позвонить клиенту и уточнить бюджет', TaskType.CALL],
    ['Показать квартиру в шоуруме', TaskType.SITE_VISIT],
    ['Отправить планировки и расчёт рассрочки', TaskType.FOLLOW_UP],
    ['Встреча в офисе продаж', TaskType.MEETING],
  ];
  const dealTasks: [string, TaskType][] = [
    ['Подготовить договор к подписанию', TaskType.OTHER],
    ['Напомнить о первом взносе', TaskType.CALL],
    ['Собрать копии паспортов', TaskType.FOLLOW_UP],
  ];
  const tasks: Prisma.TaskCreateManyInput[] = [];
  const addTask = (
    [title, type]: [string, TaskType],
    link: Partial<Prisma.TaskCreateManyInput>,
  ) => {
    const done = chance(0.25);
    const days = done ? int(1, 6) : -int(-2, 6);
    tasks.push({
      title,
      type,
      status: done
        ? TaskStatus.DONE
        : chance(0.3)
          ? TaskStatus.IN_PROGRESS
          : TaskStatus.TODO,
      outcome: done ? 'Выполнено' : null,
      priority: pick([
        TaskPriority.MEDIUM,
        TaskPriority.MEDIUM,
        TaskPriority.HIGH,
        TaskPriority.LOW,
      ]),
      dueDate: officeTime(days),
      createdAt: officeTime(int(6, 9)),
      companyId,
      ...link,
      assignedToId: link.assignedToId,
    });
  };
  for (const lead of shuffle(openLeads).slice(0, 24)) {
    addTask(pick(leadTasks), {
      leadId: lead.id,
      assignedToId: lead.managerId,
      branchId: lead.branchId,
    });
  }
  for (const deal of deals.filter(
    (d) =>
      d.status === DealStatus.RESERVED ||
      d.status === DealStatus.CONTRACT_SIGNED,
  )) {
    addTask(pick(dealTasks), {
      dealId: deal.id,
      clientId: deal.clientId,
      assignedToId: deal.managerId,
      branchId: deal.branchId,
    });
  }

  await db.unit.createMany({ data: unitRows });
  await db.client.createMany({ data: clients });
  await db.lead.createMany({ data: leads });
  await db.deal.createMany({ data: deals });
  await db.paymentSchedule.createMany({ data: schedules });
  await db.payment.createMany({ data: payments });
  await db.task.createMany({ data: tasks });
  await db.activity.createMany({ data: activities });
  const counters = (counts: Map<number, number>) =>
    [...counts].map(([y, lastSequence]) => ({
      companyId,
      year: y,
      lastSequence,
    }));
  await db.dealNumberCounter.createMany({
    data: counters(dealNumbers.counts),
  });
  await db.receiptNumberCounter.createMany({
    data: counters(receiptNumbers.counts),
  });

  return {
    company: COMPANY_NAME,
    admin: admin.email,
    units: unitRows.length,
    clients: clients.length,
    leads: leads.length,
    deals: deals.length,
    payments: payments.length,
    tasks: tasks.length,
  };
}

async function main() {
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
  });
  try {
    const existing = await prisma.company.findFirst({
      where: { name: COMPANY_NAME },
    });
    if (existing) {
      console.log(`DEMO COMPANY already there (${existing.id}), nothing added`);
      return;
    }
    const result = await prisma.$transaction(build, {
      maxWait: 20_000,
      timeout: 300_000,
    });
    console.log(`DEMO COMPANY added ${JSON.stringify(result)}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error('DEMO COMPANY failed:', error);
  process.exit(1);
});
