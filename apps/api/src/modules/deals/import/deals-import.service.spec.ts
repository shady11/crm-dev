import { parseDealRow } from './deals-import.service';

const TODAY = '2026-12-13';

const base = {
  project: 'ЖК Орион',
  unit: '12',
  clientPhone: '0555 123 456',
  salePrice: '5 200 000',
  status: 'Бронь',
};

const codes = (cells: Record<string, string | number>) =>
  parseDealRow(cells, TODAY).problems.map((p) => p.code);

describe('parseDealRow', () => {
  it('reads a reservation with words, spaced numbers and day-first dates', () => {
    const { row, problems } = parseDealRow(
      {
        ...base,
        clientName: '  Айгерим   Токтогулова ',
        reservedAt: '01.12.2026',
        paid: '100 000',
        paymentMethod: 'Наличные',
      },
      TODAY,
    );
    expect(problems).toEqual([]);
    expect(row).toMatchObject({
      phone: '+996555123456',
      clientName: 'Айгерим Токтогулова',
      status: 'RESERVED',
      reservedAt: '2026-12-01',
      paidAt: '2026-12-01',
      paymentMethod: 'CASH',
      intervalMonths: 1,
    });
    expect(row?.salePrice.toNumber()).toBe(5_200_000);
    expect(row?.paid.toNumber()).toBe(100_000);
  });

  it('dates a signed deal and its payment by the contract when nothing else is given', () => {
    const { row } = parseDealRow(
      {
        ...base,
        status: 'Рассрочка',
        contractNumber: 'ДКП-15',
        contractDate: '15.03.2026',
        paid: 2_400_000,
        installments: 12,
        firstPaymentDate: '15.01.2027',
      },
      TODAY,
    );
    expect(row).toMatchObject({
      status: 'ACTIVE',
      contractDate: '2026-03-15',
      reservedAt: '2026-03-15',
      paidAt: '2026-03-15',
      installments: 12,
      firstPaymentDate: '2027-01-15',
      paymentMethod: 'OTHER',
    });
  });

  it('names every problem in a row', () => {
    expect(
      codes({
        project: '',
        unit: '',
        clientPhone: '12',
        salePrice: 'много',
        status: 'непонятно',
        financingType: 'бартер',
        paymentMethod: 'чек',
      }),
    ).toEqual([
      'projectRequired',
      'unitRequired',
      'phoneInvalid',
      'salePriceInvalid',
      'statusInvalid',
      'financingInvalid',
      'methodInvalid',
    ]);
  });

  it('wants a contract for a signed deal and full payment for a completed one', () => {
    expect(codes({ ...base, status: 'Договор' })).toEqual(['contractRequired']);
    expect(
      codes({
        ...base,
        status: 'Завершена',
        contractNumber: 'X',
        contractDate: '01.02.2026',
        paid: 100,
      }),
    ).toEqual(['completedNotPaid']);
    expect(codes({ ...base, paid: 6_000_000 })).toEqual(['paidExceedsPrice']);
  });

  it('keeps dates in the past and schedules for deals in installments', () => {
    expect(codes({ ...base, reservedAt: '01.01.2027' })).toEqual([
      'dateInFuture',
    ]);
    expect(codes({ ...base, reservedAt: '31.02.2026' })).toEqual([
      'reservedAtInvalid',
    ]);
    expect(
      codes({ ...base, installments: 6, firstPaymentDate: '01.01.2027' }),
    ).toEqual(['scheduleOnlyActive']);
    const active = {
      ...base,
      status: 'active',
      contractNumber: 'X',
      contractDate: '01.02.2026',
    };
    expect(codes({ ...active, installments: 6 })).toEqual([
      'firstPaymentDateRequired',
    ]);
    expect(
      codes({
        ...active,
        installments: 6,
        firstPaymentDate: '01.01.2027',
        paid: 5_200_000,
      }),
    ).toEqual(['nothingToSchedule']);
    expect(codes({ ...active, installments: 0.5, intervalMonths: 13 })).toEqual(
      ['installmentsInvalid', 'intervalInvalid'],
    );
  });
});
