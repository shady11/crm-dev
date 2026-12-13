import { BadRequestException } from '@nestjs/common';
import { ClientsImportService } from './clients-import.service';

const csv = (lines: string[]) =>
  ({ buffer: Buffer.from(lines.join('\n'), 'utf-8') }) as Express.Multer.File;

describe('ClientsImportService', () => {
  const admin = {
    id: 'u1',
    companyId: 'c1',
    branchId: null,
    isBranchScoped: false,
    permissions: ['clients.create', 'clients.edit'],
  } as any;

  function build(existing: Record<string, unknown>[] = []) {
    const prisma: any = {
      client: {
        findMany: jest.fn().mockResolvedValue(existing),
        create: jest
          .fn()
          .mockImplementation(({ data }) =>
            Promise.resolve({ id: 'new', ...data }),
          ),
        update: jest.fn().mockResolvedValue({}),
      },
      activity: { create: jest.fn().mockResolvedValue({}) },
      $transaction: jest.fn((fn: any) => fn(prisma)),
    };
    return { service: new ClientsImportService(prisma), prisma };
  }

  const known = {
    id: 'k1',
    phone: '+996555123456',
    branchId: null,
    whatsapp: null,
    email: 'old@example.com',
    passport: null,
    pin: null,
    birthDate: null,
    address: null,
    notes: null,
  };

  it('creates new clients, fills blanks on known ones and never overwrites', async () => {
    const { service, prisma } = build([known]);
    const result = await service.importFromFile(
      admin,
      csv([
        'ФИО;Телефон;Email;Паспорт;ПИН;Дата рождения',
        'Новый Клиент;0700 111 222;new@example.com;an 111;21234567890123;12.03.1990',
        'Известный;0555 123 456;other@example.com;AN222;;',
      ]),
      false,
    );
    expect(result).toMatchObject({
      created: 1,
      updated: 1,
      unchanged: 0,
      failed: 0,
    });
    expect(prisma.client.create.mock.calls[0][0].data).toMatchObject({
      fullName: 'Новый Клиент',
      phone: '+996700111222',
      email: 'new@example.com',
      passport: 'AN111',
      pin: '21234567890123',
      birthDate: new Date('1990-03-12T00:00:00.000Z'),
      companyId: 'c1',
    });
    // The email was already there; only the blank passport is filled.
    expect(prisma.client.update).toHaveBeenCalledWith({
      where: { id: 'k1' },
      data: { passport: 'AN222' },
    });
  });

  it('reports bad rows with codes and saves nothing in a preview', async () => {
    const { service, prisma } = build();
    const result = await service.importFromFile(
      admin,
      csv([
        'Name,Phone,Email,PIN,Date of birth',
        'A,0700111222,,,',
        'Bob,12,,,',
        'Carl,0700222333,not-an-email,123,31.02.1990',
        'Dan,0700 222 333,,,',
        'Eve,0700222333,,,',
      ]),
      true,
    );
    expect(result).toMatchObject({ preview: true, created: 1, failed: 4 });
    expect(
      result.errors.map((e) => [e.row, e.codes.map((c) => c.code)]),
    ).toEqual([
      [2, ['fullNameRequired']],
      [3, ['phoneInvalid']],
      [4, ['emailInvalid', 'pinInvalid', 'birthDateInvalid']],
      [6, ['duplicateInFile']],
    ]);
    expect(prisma.client.create).not.toHaveBeenCalled();
  });

  it('names the missing columns', async () => {
    const { service } = build();
    await expect(
      service.importFromFile(admin, csv(['Name,Email', 'A,a@b.c']), true),
    ).rejects.toThrow(BadRequestException);
  });

  it("leaves another branch's client alone for a branch-scoped importer", async () => {
    const { service, prisma } = build([{ ...known, branchId: 'b2' }]);
    const result = await service.importFromFile(
      { ...admin, isBranchScoped: true, branchId: 'b1' },
      csv(['ФИО,Телефон,Паспорт', 'Известный,0555123456,AN1']),
      false,
    );
    expect(result.errors[0].codes[0].code).toBe('otherBranch');
    expect(prisma.client.update).not.toHaveBeenCalled();
  });
});
