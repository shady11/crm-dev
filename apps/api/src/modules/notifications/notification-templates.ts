/**
 * Keys the web app translates under "notifications:templates.<key>", with
 * the values each one is given. Values are raw (a status code, an amount
 * and its currency, an ISO date) so the client can format them in the
 * reader's language. Keep in sync with the locale files.
 */
export type NotificationTemplate =
  // To the platform operator — see PlatformNotificationsService.
  | {
      templateKey: 'planRequested';
      params: { companyName: string; planName: string; byName: string };
    }
  | {
      templateKey: 'planRequestApproved';
      params: { companyName: string; planName: string };
    }
  | {
      templateKey: 'planRequestDismissed';
      params: { companyName: string; planName: string };
    }
  | {
      templateKey: 'planRequestCanceled';
      params: { companyName: string; planName: string };
    }
  | {
      templateKey: 'planLimitReached';
      params: {
        companyName: string;
        resource: 'projects' | 'users';
        limit: number;
      };
    }
  | {
      templateKey: 'subscriptionEnding';
      params: { companyName: string; planName: string; date: string };
    }
  | {
      templateKey: 'subscriptionExpired';
      params: { companyName: string; planName: string; date: string };
    }
  | {
      templateKey: 'trialEnding';
      params: { companyName: string; planName: string; date: string };
    }
  | {
      templateKey: 'trialEnded';
      params: { companyName: string; planName: string; date: string };
    }
  // Support: a company wrote (to the operator); support answered or closed (to the company).
  | {
      templateKey: 'supportRequested';
      params: { companyName: string; subject: string; byName: string };
    }
  | {
      templateKey: 'supportMessage';
      params: { companyName: string; subject: string; byName: string };
    }
  | { templateKey: 'supportReplied'; params: { subject: string } }
  | { templateKey: 'supportClosed'; params: { subject: string } }
  | {
      templateKey: 'discountApprovalRequested';
      params: { dealNumber: string; percent: number };
    }
  | { templateKey: 'discountApproved'; params: { dealNumber: string } }
  // E2E-21: granted at less than the manager asked.
  | {
      templateKey: 'discountApprovedPartially';
      params: { dealNumber: string; percent: number; requested: number };
    }
  | {
      templateKey: 'discountRejected';
      params: { dealNumber: string; reason: string };
    }
  | {
      templateKey: 'dealStatusChanged';
      params: { dealNumber: string; status: string };
    }
  | { templateKey: 'reservationExpired'; params: { dealNumber: string } }
  // SH-10: the same lapse, told to the branch's Sales Head.
  | {
      templateKey: 'teamReservationExpired';
      params: { dealNumber: string; managerName: string };
    }
  | {
      templateKey: 'teamReservationExpiredHeld';
      params: {
        dealNumber: string;
        managerName: string;
        amount: number;
        currency: string | null;
      };
    }
  | {
      templateKey: 'reservationExpiring';
      params: { dealNumber: string; date: string };
    }
  // SH-11: a manager at the extension limit asks; the team lead's
  // extension resolves the ask and tells the manager.
  | {
      templateKey: 'reservationExtensionRequested';
      params: { dealNumber: string; byName: string; date: string };
    }
  | {
      templateKey: 'reservationExtensionGranted';
      params: { dealNumber: string; byName: string; date: string };
    }
  | {
      templateKey: 'reservationExtendedPastLimit';
      params: {
        dealNumber: string;
        byName: string;
        date: string;
        reason: string;
      };
    }
  | {
      templateKey: 'paymentReceived';
      params: { dealNumber: string; amount: number; currency: string | null };
    }
  | {
      templateKey: 'refundIssued';
      params: { dealNumber: string; amount: number; currency: string | null };
    }
  // E2E-4: an activated deal waits on Finance for its schedule.
  | {
      templateKey: 'paymentScheduleNeeded';
      params: { dealNumber: string; amount: number; currency: string | null };
    }
  | {
      templateKey: 'paymentScheduleCreated';
      params: { dealNumber: string; byName: string };
    }
  | {
      templateKey: 'moneyHeld';
      params: { dealNumber: string; amount: number; currency: string | null };
    }
  | {
      templateKey: 'paymentVoided';
      params: {
        dealNumber: string;
        amount: number;
        currency: string | null;
        reason: string;
      };
    }
  | { templateKey: 'paymentDueSoon'; params: { dealNumber: string } }
  | { templateKey: 'paymentDueToday'; params: { dealNumber: string } }
  | {
      templateKey: 'paymentOverdue';
      params: { dealNumber: string; days: number };
    }
  // E2E-9: a system task also carries its own template, to name it in the reader's language.
  | {
      templateKey: 'taskAssigned';
      params: { taskTitle: string } & TaskTemplateRef;
    }
  | {
      templateKey: 'taskDueSoon';
      params: { taskTitle: string } & TaskTemplateRef;
    }
  | {
      templateKey: 'taskOverdue';
      params: { taskTitle: string } & TaskTemplateRef;
    }
  | {
      templateKey: 'taskEscalated';
      params: { taskTitle: string; days: number } & TaskTemplateRef;
    }
  | {
      templateKey: 'documentUploaded';
      params: { dealNumber: string; fileName: string };
    }
  | {
      templateKey: 'discountApprovalReminder';
      params: { dealNumber: string; percent: number; days: number };
    }
  | {
      templateKey: 'discountRequestApproved';
      params: { dealNumber: string; percent: number; byName: string };
    }
  | {
      templateKey: 'discountRequestRejected';
      params: { dealNumber: string; percent: number; byName: string };
    }
  | {
      templateKey: 'discountRequestWithdrawn';
      params: { dealNumber: string; percent: number };
    }
  | {
      templateKey: 'leadReassigned';
      params: { leadName: string; byName: string; tasks: number };
    }
  | {
      templateKey: 'dealReassigned';
      params: { dealNumber: string; byName: string; tasks: number };
    }
  // SH-2: list-price changes. fromPrice / toPrice are raw numbers in the
  // company currency.
  | {
      templateKey: 'unitPriceChangeRequested';
      params: UnitPriceParams & {
        fromPrice: number;
        toPrice: number;
        byName: string;
      };
    }
  | {
      templateKey: 'unitPriceChangeApproved';
      params: UnitPriceParams & { toPrice: number; byName: string };
    }
  | {
      templateKey: 'unitPriceChangeRejected';
      params: UnitPriceParams & { byName: string; reason: string };
    }
  | {
      templateKey: 'unitPriceChanged';
      params: UnitPriceParams & {
        fromPrice: number;
        toPrice: number;
        byName: string;
      };
    }
  | {
      templateKey: 'unitPriceRequestApproved';
      params: UnitPriceParams & { byName: string };
    }
  | {
      templateKey: 'unitPriceRequestRejected';
      params: UnitPriceParams & { byName: string };
    }
  // CA-7: a unit import's price changes, one notice per file.
  | {
      templateKey: 'unitPricesImported';
      params: {
        project: string;
        updated: number;
        requested: number;
        byName: string;
      };
    }
  | {
      templateKey: 'unitPricesImportRequested';
      params: {
        project: string;
        updated: number;
        requested: number;
        byName: string;
      };
    }
  // G10: a bulk repricing's price changes, one notice per repricing.
  | {
      templateKey: 'unitPricesRepriced';
      params: {
        project: string;
        updated: number;
        requested: number;
        byName: string;
      };
    }
  | {
      templateKey: 'unitPricesRepriceRequested';
      params: {
        project: string;
        updated: number;
        requested: number;
        byName: string;
      };
    }
  | {
      templateKey: 'unitPricesRepriceApproved';
      params: { project: string; count: number; byName: string };
    }
  | {
      templateKey: 'unitPricesRepriceRejected';
      params: {
        project: string;
        count: number;
        byName: string;
        reason: string;
      };
    }
  // New Direct messages: in the inbox, and from someone who is a lead.
  | { templateKey: 'instagramInbox'; params: { username: string } }
  | { templateKey: 'instagramMessage'; params: { leadName: string } }
  // SH-5: bulk moves and a manager's handover, one notification each.
  | {
      templateKey: 'leadsReassigned';
      params: { leads: number; byName: string; tasks: number };
    }
  | {
      templateKey: 'dealsReassigned';
      params: { deals: number; byName: string; tasks: number };
    }
  | {
      templateKey: 'workHandedOver';
      params: {
        fromName: string;
        byName: string;
        leads: number;
        deals: number;
        tasks: number;
      };
    };

type UnitPriceParams = {
  unit: string;
  project: string;
  currency: string | null;
};

/** E2E-9: a system task's own template, to name it in the reader's language. */
type TaskTemplateRef = {
  taskTemplateKey?: string;
  taskTemplateParams?: Record<string, string>;
};
