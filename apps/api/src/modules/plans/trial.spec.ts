import { SubscriptionStatus } from '@/generated/prisma/client';
import {
  isTrialOver,
  readOnlyPermissions,
  readOnlyReason,
  startTrial,
  trialEndsAt,
} from './trial';

const DAY = 24 * 60 * 60 * 1000;
const now = new Date('2026-12-05T10:00:00Z');

describe('trial', () => {
  describe('startTrial', () => {
    it('puts a new company on the trial plan for its trial days', async () => {
      const db = {
        plan: {
          findFirst: jest
            .fn()
            .mockResolvedValue({ id: 'biz', name: 'Business', trialDays: 14 }),
        },
        subscription: { create: jest.fn() },
      };

      const trial = await startTrial(db as any, 'c1', now);

      expect(db.plan.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { isActive: true, trialDays: { not: null } },
        }),
      );
      expect(db.subscription.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          companyId: 'c1',
          planId: 'biz',
          status: SubscriptionStatus.TRIAL,
          currentPeriodEnd: new Date(now.getTime() + 14 * DAY),
        }),
      });
      expect(trial).toEqual({
        plan: 'Business',
        endsAt: new Date(now.getTime() + 14 * DAY),
      });
    });

    it('leaves the company without a plan when no plan offers a trial', async () => {
      const db = {
        plan: { findFirst: jest.fn().mockResolvedValue(null) },
        subscription: { create: jest.fn() },
      };

      expect(await startTrial(db as any, 'c1', now)).toBeNull();
      expect(db.subscription.create).not.toHaveBeenCalled();
    });
  });

  describe('isTrialOver / trialEndsAt', () => {
    const trial = (
      end: Date | null,
      status: SubscriptionStatus = SubscriptionStatus.TRIAL,
    ) => ({
      status,
      currentPeriodEnd: end,
    });

    it('a running trial: not over, ends on its end date', () => {
      const end = new Date(now.getTime() + 3 * DAY);
      expect(isTrialOver(trial(end), now)).toBe(false);
      expect(trialEndsAt(trial(end), now)).toBe(end.toISOString());
    });

    it('a trial past its end date is over', () => {
      const end = new Date(now.getTime() - 1000);
      expect(isTrialOver(trial(end), now)).toBe(true);
      expect(trialEndsAt(trial(end), now)).toBeNull();
    });

    it('a paid plan past its date is not a trial that is over', () => {
      const past = new Date(now.getTime() - DAY);
      expect(isTrialOver(trial(past, SubscriptionStatus.ACTIVE), now)).toBe(
        false,
      );
      expect(isTrialOver(trial(past, SubscriptionStatus.PAST_DUE), now)).toBe(
        false,
      );
    });

    it('no subscription, or a trial with no end date, is never over', () => {
      expect(isTrialOver(null, now)).toBe(false);
      expect(isTrialOver(trial(null), now)).toBe(false);
    });
  });

  it('says why a company is read-only, and when it is not', () => {
    const past = new Date(now.getTime() - DAY);
    const future = new Date(now.getTime() + DAY);
    const reason = (status: SubscriptionStatus, currentPeriodEnd: Date) =>
      readOnlyReason({ status, currentPeriodEnd }, now);

    expect(reason(SubscriptionStatus.TRIAL, past)).toBe('TRIAL_ENDED');
    expect(reason(SubscriptionStatus.TRIAL, future)).toBeNull();
    // Whatever the date: the operator set these by hand.
    expect(reason(SubscriptionStatus.PAST_DUE, future)).toBe('PAST_DUE');
    expect(reason(SubscriptionStatus.CANCELED, future)).toBe('CANCELED');
    // A passed date alone only reminds the operator.
    expect(reason(SubscriptionStatus.ACTIVE, past)).toBeNull();
    expect(readOnlyReason(null, now)).toBeNull();
  });

  it('read-only keeps only what lets a user look', () => {
    expect(
      readOnlyPermissions([
        'leads.view',
        'leads.create',
        'deals.manage',
        'activities.view_own',
        'dashboard.finance_overview',
        'company_settings.view',
        'company_settings.edit',
        'tasks.change_status',
      ]),
    ).toEqual([
      'leads.view',
      'activities.view_own',
      'dashboard.finance_overview',
      'company_settings.view',
    ]);
  });
});
