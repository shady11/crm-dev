import { taskText } from './task-templates';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { TaskPriority, TaskStatus, TaskType } from '@/generated/prisma/client';
import { AuthUser } from '@/common/types/auth-user.type';
import { TasksService } from './tasks.service';
import { TaskNotFoundException } from './exceptions/task-not-found.exception';

/**
 * TasksService covers BR-B1 branch scoping (this time derived from the
 * assignee rather than stamped from the actor), the single-entity-link rule
 * (a task may link to at most one of lead/client/deal), and the
 * self-assignment notification suppression that keeps someone from getting
 * pinged about a task they just assigned to themselves.
 */
describe('TasksService', () => {
  const branchUser: AuthUser = {
    id: 'user-1',
    email: 'manager@crm.dev',
    name: 'Manager',
    roleId: 'role-sales-manager',
    roleName: 'Sales Manager',
    isBranchScoped: true,
    companyId: 'company-1',
    company: null,
    branchId: 'branch-1',
    branch: null,
  };

  const adminUser: AuthUser = {
    ...branchUser,
    id: 'admin-1',
    roleId: 'role-company-admin',
    roleName: 'Company Admin',
    isBranchScoped: false,
    branchId: null,
    permissions: ['tasks.view', 'tasks.edit'],
  };

  function build(opts: { task?: unknown; assignee?: unknown } = {}) {
    const prisma = {
      task: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
        findFirst: jest.fn().mockResolvedValue(opts.task ?? null),
        create: jest
          .fn()
          .mockImplementation(({ data }) =>
            Promise.resolve({ id: 'task-new', ...data }),
          ),
        update: jest
          .fn()
          .mockImplementation(({ data }) =>
            Promise.resolve({ id: 'task-1', ...data }),
          ),
        groupBy: jest.fn().mockResolvedValue([]),
      },
      user: {
        findFirst: jest.fn().mockResolvedValue(opts.assignee ?? null),
      },
      activity: {
        create: jest.fn().mockResolvedValue({ id: 'activity-1' }),
      },
    };
    const notifications = { create: jest.fn().mockResolvedValue({}) };

    const service = new TasksService(prisma as any, notifications as any);
    return { service, prisma, notifications };
  }

  const createDto = (overrides: Record<string, unknown> = {}) =>
    ({
      title: 'Follow up',
      assignedToId: 'assignee-1',
      ...overrides,
    }) as any;

  describe('findAll', () => {
    it('rejects when the user has no company', async () => {
      const { service } = build();
      await expect(
        service.findAll({ ...branchUser, companyId: null }, {}),
      ).rejects.toThrow(ForbiddenException);
    });

    it('scopes branch-scoped roles to their own branch', async () => {
      const { service, prisma } = build();
      await service.findAll(branchUser, {});

      expect(prisma.task.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            companyId: 'company-1',
            branchId: 'branch-1',
          }),
        }),
      );
    });

    it('filters overdue tasks by a past due date and excludes DONE/CANCELLED', async () => {
      const { service, prisma } = build();
      await service.findAll(adminUser, { overdue: true } as any);

      const where = (prisma.task.findMany as jest.Mock).mock.calls[0][0].where;
      expect(where.dueDate).toEqual({ lt: expect.any(Date) });
      expect(where.status).toEqual({
        notIn: [TaskStatus.DONE, TaskStatus.CANCELLED],
      });
    });

    it('builds a case-insensitive title search', async () => {
      const { service, prisma } = build();
      await service.findAll(adminUser, { search: 'contract' } as any);

      const where = (prisma.task.findMany as jest.Mock).mock.calls[0][0].where;
      expect(where.title).toEqual({
        contains: 'contract',
        mode: 'insensitive',
      });
    });
  });

  describe('findOne', () => {
    it('throws TaskNotFoundException for a task outside the caller scope', async () => {
      const { service } = build({ task: null });
      await expect(service.findOne(adminUser, 'missing')).rejects.toThrow(
        TaskNotFoundException,
      );
    });
  });

  describe('create', () => {
    it('rejects a task linked to more than one of lead/client/deal', async () => {
      const { service } = build({
        assignee: { id: 'assignee-1', branchId: 'branch-1' },
      });
      await expect(
        service.create(
          adminUser,
          createDto({ leadId: 'lead-1', clientId: 'client-1' }),
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('allows a task linked to exactly one entity', async () => {
      const { service } = build({
        assignee: { id: 'assignee-1', branchId: 'branch-1' },
      });
      await expect(
        service.create(adminUser, createDto({ leadId: 'lead-1' })),
      ).resolves.toBeDefined();
    });

    it('lets tasks.create_own create a task for yourself, assigned to you by default', async () => {
      const { service, prisma } = build({
        assignee: { id: branchUser.id, branchId: 'branch-1' },
      });
      const own: AuthUser = {
        ...branchUser,
        permissions: ['tasks.view', 'tasks.create_own'],
      };
      await service.create(own, createDto({ assignedToId: undefined }));

      expect(prisma.task.create.mock.calls[0][0].data.assignedToId).toBe(
        branchUser.id,
      );
    });

    it('refuses tasks.create_own a task for someone else', async () => {
      const { service, prisma } = build({
        assignee: { id: 'assignee-1', branchId: 'branch-1' },
      });
      const own: AuthUser = {
        ...branchUser,
        permissions: ['tasks.view', 'tasks.create_own'],
      };
      await expect(
        service.create(own, createDto({ assignedToId: 'assignee-1' })),
      ).rejects.toThrow(ForbiddenException);
      expect(prisma.task.create).not.toHaveBeenCalled();
    });

    it('rejects assigning to a user outside the branch-scoped actor own branch', async () => {
      const { service } = build({ assignee: null });
      await expect(service.create(branchUser, createDto())).rejects.toThrow(
        BadRequestException,
      );
    });

    it('derives branchId from the assignee, not the creating user', async () => {
      const { service, prisma } = build({
        assignee: { id: 'assignee-1', branchId: 'branch-9' },
      });
      await service.create(adminUser, createDto());

      expect(prisma.task.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ branchId: 'branch-9' }),
        }),
      );
    });

    it('notifies the assignee when the task is assigned to someone else', async () => {
      const { service, notifications } = build({
        assignee: { id: 'assignee-1', branchId: 'branch-1' },
      });
      await service.create(adminUser, createDto());

      expect(notifications.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'assignee-1',
          type: 'TASK_ASSIGNED',
        }),
      );
    });

    it('skips the notification when a user assigns a task to themselves', async () => {
      const { service, notifications } = build({
        assignee: { id: 'admin-1', branchId: null },
      });
      await service.create(adminUser, createDto({ assignedToId: 'admin-1' }));

      expect(notifications.create).not.toHaveBeenCalled();
    });
  });

  describe('update', () => {
    it('404s before validating anything else when the task is out of scope', async () => {
      const { service } = build({ task: null });
      await expect(
        service.update(adminUser, 'missing', {} as any),
      ).rejects.toThrow(TaskNotFoundException);
    });

    it('rejects updating to link more than one entity', async () => {
      const { service } = build({ task: { id: 'task-1' } });
      await expect(
        service.update(adminUser, 'task-1', {
          leadId: 'lead-1',
          dealId: 'deal-1',
        } as any),
      ).rejects.toThrow(BadRequestException);
    });

    it('moves the task branch when reassigned to someone in a different branch', async () => {
      const { service, prisma } = build({
        task: { id: 'task-1' },
        assignee: { id: 'assignee-2', branchId: 'branch-2' },
      });

      await service.update(adminUser, 'task-1', {
        assignedToId: 'assignee-2',
      } as any);

      expect(prisma.task.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ branchId: 'branch-2' }),
        }),
      );
    });

    it('leaves branchId untouched when the assignee is not being changed', async () => {
      const { service, prisma } = build({ task: { id: 'task-1' } });
      await service.update(adminUser, 'task-1', { title: 'New title' } as any);

      const data = (prisma.task.update as jest.Mock).mock.calls[0][0].data;
      expect(data.branchId).toBeUndefined();
    });
    it('keeps working on a task whose unchanged assignee has since been deactivated', async () => {
      const { service, prisma } = build({
        task: { id: 'task-1', assignedToId: 'gone-1' },
        assignee: null,
      });

      await service.update(adminUser, 'task-1', {
        assignedToId: 'gone-1',
        title: 'New title',
      } as any);

      expect(prisma.user.findFirst).not.toHaveBeenCalled();
      expect(prisma.task.update).toHaveBeenCalled();
    });
  });

  describe('assignees', () => {
    it("lists active, non-platform people in the caller's own branch for a branch-scoped role", async () => {
      const { service, prisma } = build();
      (prisma.user as any).findMany = jest.fn().mockResolvedValue([]);

      await service.findAssignees(branchUser);

      expect((prisma.user as any).findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            companyId: 'company-1',
            deletedAt: null,
            isActive: true,
            isSuperAdmin: false,
            branchId: 'branch-1',
          },
        }),
      );
    });

    it('lists the whole company for a company-wide role', async () => {
      const { service, prisma } = build();
      (prisma.user as any).findMany = jest.fn().mockResolvedValue([]);

      await service.findAssignees(adminUser);

      expect(
        (prisma.user as any).findMany.mock.calls[0][0].where.branchId,
      ).toBeUndefined();
    });

    it('refuses an assignee outside that list, naming the branch for a branch-scoped role', async () => {
      const { service, prisma } = build({ assignee: null });

      await expect(
        service.create(
          { ...branchUser, permissions: ['tasks.create'] },
          createDto({ assignedToId: 'other-branch' }),
        ),
      ).rejects.toThrow('Assignee must be an active member of your branch.');
      expect(prisma.user.findFirst).toHaveBeenCalledWith({
        where: expect.objectContaining({
          id: 'other-branch',
          branchId: 'branch-1',
          isActive: true,
          deletedAt: null,
        }),
      });
    });
  });

  describe('updateStatus', () => {
    it('404s for a task out of scope', async () => {
      const { service } = build({ task: null });
      await expect(
        service.updateStatus(adminUser, 'missing', {
          status: TaskStatus.DONE,
        } as any),
      ).rejects.toThrow(TaskNotFoundException);
    });

    it('updates the status and outcome fields', async () => {
      const { service, prisma } = build({ task: { id: 'task-1' } });
      await service.updateStatus(adminUser, 'task-1', {
        status: TaskStatus.DONE,
        outcome: 'Called — qualified',
      } as any);

      expect(prisma.task.update).toHaveBeenCalledWith({
        where: { id: 'task-1' },
        data: { status: TaskStatus.DONE, outcome: 'Called — qualified' },
        include: expect.anything(),
      });
    });

    it('requires an outcome when closing a task as DONE or CANCELLED', async () => {
      const { service } = build({
        task: { id: 'task-1', status: TaskStatus.TODO },
      });
      await expect(
        service.updateStatus(adminUser, 'task-1', {
          status: TaskStatus.DONE,
        } as any),
      ).rejects.toThrow(BadRequestException);
    });

    it('does not require an outcome for a non-closing transition', async () => {
      const { service, prisma } = build({
        task: { id: 'task-1', status: TaskStatus.TODO },
      });
      await service.updateStatus(adminUser, 'task-1', {
        status: TaskStatus.IN_PROGRESS,
      } as any);

      expect(prisma.task.update).toHaveBeenCalledWith({
        where: { id: 'task-1' },
        data: { status: TaskStatus.IN_PROGRESS, outcome: undefined },
        include: expect.anything(),
      });
    });

    describe('with tasks.change_status only', () => {
      const manager: AuthUser = {
        ...branchUser,
        permissions: ['tasks.view', 'tasks.change_status'],
      };

      it('moves a task assigned to the caller', async () => {
        const { service, prisma } = build({
          task: {
            id: 'task-1',
            status: TaskStatus.TODO,
            assignedToId: manager.id,
          },
        });
        await service.updateStatus(manager, 'task-1', {
          status: TaskStatus.IN_PROGRESS,
        } as any);

        expect(prisma.task.update).toHaveBeenCalled();
      });

      it("rejects moving someone else's task", async () => {
        const { service, prisma } = build({
          task: {
            id: 'task-1',
            status: TaskStatus.TODO,
            assignedToId: 'someone-else',
          },
        });
        await expect(
          service.updateStatus(manager, 'task-1', {
            status: TaskStatus.IN_PROGRESS,
          } as any),
        ).rejects.toThrow(ForbiddenException);
        expect(prisma.task.update).not.toHaveBeenCalled();
      });
    });
  });

  describe('remove', () => {
    it('404s for a task out of scope', async () => {
      const { service } = build({ task: null });
      await expect(service.remove(adminUser, 'missing')).rejects.toThrow(
        TaskNotFoundException,
      );
    });

    it('soft-deletes by setting deletedAt', async () => {
      const { service, prisma } = build({ task: { id: 'task-1' } });
      const result = await service.remove(adminUser, 'task-1');

      expect(prisma.task.update).toHaveBeenCalledWith({
        where: { id: 'task-1' },
        data: { deletedAt: expect.any(Date) },
      });
      expect(result).toEqual({ success: true });
    });
  });

  describe('restore', () => {
    it('404s when there is no deleted task in scope', async () => {
      const { service } = build({ task: null });
      await expect(service.restore(adminUser, 'missing')).rejects.toThrow(
        TaskNotFoundException,
      );
    });

    it('only looks at soft-deleted tasks and clears deletedAt', async () => {
      const { service, prisma } = build({ task: { id: 'task-1' } });
      await service.restore(adminUser, 'task-1');

      expect(prisma.task.findFirst).toHaveBeenCalledWith({
        where: expect.objectContaining({
          id: 'task-1',
          deletedAt: { not: null },
        }),
      });
      expect(prisma.task.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'task-1' },
          data: { deletedAt: null },
        }),
      );
    });
  });

  describe('getStatusSummary', () => {
    it('rejects when the user has no company', async () => {
      const { service } = build();
      await expect(
        service.getStatusSummary({ ...adminUser, companyId: null }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('fills every TaskStatus with a zero count when groupBy returns nothing for it', async () => {
      const { service, prisma } = build();
      prisma.task.groupBy.mockResolvedValue([
        { status: TaskStatus.DONE, _count: { _all: 3 } },
      ]);

      const summary = await service.getStatusSummary(adminUser);

      expect(summary).toEqual(
        Object.values(TaskStatus).map((status) => ({
          status,
          count: status === TaskStatus.DONE ? 3 : 0,
        })),
      );
    });

    it('scopes branch-scoped roles to their own branch, ignoring any passed branchId', async () => {
      const { service, prisma } = build();
      await service.getStatusSummary(branchUser, 'other-branch');

      expect(prisma.task.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ branchId: 'branch-1' }),
        }),
      );
    });
  });

  describe('createAutomated', () => {
    it('returns null without creating a task when the assignee no longer exists', async () => {
      const { service, prisma } = build({ assignee: null });

      const result = await service.createAutomated({
        companyId: 'company-1',
        assignedToId: 'gone',
        actorId: 'system',
        text: taskText('firstContactCall', { name: 'John' }),
        type: TaskType.CALL,
        dueDate: new Date(),
      });

      expect(result).toBeNull();
      expect(prisma.task.create).not.toHaveBeenCalled();
    });

    it('derives branchId from the assignee and defaults priority to MEDIUM', async () => {
      const { service, prisma } = build({
        assignee: { id: 'assignee-1', branchId: 'branch-9' },
      });

      await service.createAutomated({
        companyId: 'company-1',
        assignedToId: 'assignee-1',
        actorId: 'system',
        text: taskText('firstContactCall', { name: 'John' }),
        type: TaskType.CALL,
        dueDate: new Date(),
      });

      expect(prisma.task.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            branchId: 'branch-9',
            priority: TaskPriority.MEDIUM,
            type: TaskType.CALL,
          }),
        }),
      );
    });

    it('notifies the assignee unless they are also the triggering actor', async () => {
      const { service, notifications } = build({
        assignee: { id: 'assignee-1', branchId: 'branch-9' },
      });

      await service.createAutomated({
        companyId: 'company-1',
        assignedToId: 'assignee-1',
        actorId: 'assignee-1',
        text: taskText('firstContactCall', { name: 'John' }),
        type: TaskType.CALL,
        dueDate: new Date(),
      });

      expect(notifications.create).not.toHaveBeenCalled();
    });

    it('logs a CREATED_TASK activity attributed to the triggering actor, not the system', async () => {
      const { service, prisma } = build({
        assignee: { id: 'assignee-1', branchId: 'branch-9' },
      });

      await service.createAutomated({
        companyId: 'company-1',
        assignedToId: 'assignee-1',
        actorId: 'lead-creator-1',
        text: taskText('firstContactCall', { name: 'John' }),
        type: TaskType.CALL,
        dueDate: new Date(),
      });

      expect(prisma.activity.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ userId: 'lead-creator-1' }),
        }),
      );
    });

    // E2E-9
    it('stores the template with the English title, and passes it on to the notification and activity', async () => {
      const { service, prisma, notifications } = build({
        assignee: { id: 'assignee-1', branchId: 'branch-9' },
      });

      await service.createAutomated({
        companyId: 'company-1',
        assignedToId: 'assignee-1',
        actorId: 'lead-creator-1',
        text: taskText('firstContactCall', { name: 'Нурлан Асанов' }),
        type: TaskType.CALL,
        dueDate: new Date(),
      });

      expect(prisma.task.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            title: 'Call Нурлан Асанов',
            templateKey: 'firstContactCall',
            templateParams: { name: 'Нурлан Асанов' },
          }),
        }),
      );
      expect(notifications.create).toHaveBeenCalledWith(
        expect.objectContaining({
          params: expect.objectContaining({
            taskTemplateKey: 'firstContactCall',
            taskTemplateParams: { name: 'Нурлан Асанов' },
          }),
        }),
      );
      expect(prisma.activity.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            templateParams: expect.objectContaining({
              taskTemplateKey: 'firstContactCall',
            }),
          }),
        }),
      );
    });
  });

  describe('completeAutomatedTasks (E2E-9)', () => {
    function db(
      tasks: {
        id: string;
        title: string;
        status: string;
        templateKey: string;
        templateParams: unknown;
      }[],
    ) {
      return {
        task: {
          findMany: jest.fn().mockResolvedValue(tasks),
          updateMany: jest.fn().mockResolvedValue({ count: tasks.length }),
        },
        activity: {
          createMany: jest.fn().mockResolvedValue({ count: tasks.length }),
        },
      };
    }

    it('marks the open system task done, with a line in its history', async () => {
      const { service } = build();
      const fake = db([
        {
          id: 't1',
          title: 'Call A',
          status: 'TODO',
          templateKey: 'firstContactCall',
          templateParams: { name: 'A' },
        },
      ]);

      const count = await service.completeAutomatedTasks(fake as any, {
        companyId: 'company-1',
        templateKey: 'firstContactCall',
        leadId: 'lead-1',
        actorId: 'user-1',
      });

      expect(count).toBe(1);
      expect(fake.task.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            templateKey: 'firstContactCall',
            leadId: 'lead-1',
            status: { in: ['TODO', 'IN_PROGRESS'] },
          }),
        }),
      );
      expect(fake.task.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['t1'] } },
        data: { status: 'DONE' },
      });
      expect(fake.activity.createMany).toHaveBeenCalledWith({
        data: [
          expect.objectContaining({
            taskId: 't1',
            templateKey: 'taskAutoCompleted',
            metadata: { fromStatus: 'TODO', toStatus: 'DONE' },
          }),
        ],
      });
    });

    it('does nothing when there is no open system task', async () => {
      const { service } = build();
      const fake = db([]);
      expect(
        await service.completeAutomatedTasks(fake as any, {
          companyId: 'company-1',
          templateKey: 'confirmDealDocuments',
          dealId: 'deal-1',
          actorId: 'user-1',
        }),
      ).toBe(0);
      expect(fake.task.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('cancelOpenTasksForDeal (SH-3)', () => {
    function db(tasks: { id: string; title: string; status: string }[]) {
      return {
        task: {
          findMany: jest.fn().mockResolvedValue(tasks),
          updateMany: jest.fn().mockResolvedValue({ count: tasks.length }),
        },
        activity: {
          createMany: jest.fn().mockResolvedValue({ count: tasks.length }),
        },
      };
    }

    it('cancels every open task on the deal, whoever holds it, and logs each one', async () => {
      const { service } = build();
      const tx = db([
        { id: 't1', title: 'Confirm documents', status: 'TODO' },
        { id: 't2', title: 'Call', status: 'IN_PROGRESS' },
      ]);

      const count = await service.cancelOpenTasksForDeal(tx as any, {
        companyId: 'company-1',
        dealId: 'deal-1',
        actorId: 'head-1',
      });

      expect(tx.task.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            companyId: 'company-1',
            dealId: 'deal-1',
            deletedAt: null,
            status: { in: ['TODO', 'IN_PROGRESS'] },
          },
        }),
      );
      expect(tx.task.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['t1', 't2'] } },
        data: { status: 'CANCELLED' },
      });
      const logged = tx.activity.createMany.mock.calls[0][0].data;
      expect(logged).toHaveLength(2);
      expect(logged[0]).toEqual(
        expect.objectContaining({
          userId: 'head-1',
          taskId: 't1',
          dealId: 'deal-1',
          templateKey: 'taskCancelledWithDeal',
          templateParams: { task: 'Confirm documents' },
        }),
      );
      expect(count).toBe(2);
    });

    it('cancels but logs nothing when no one can be named as the actor', async () => {
      const { service } = build();
      const tx = db([{ id: 't1', title: 'Confirm documents', status: 'TODO' }]);

      await service.cancelOpenTasksForDeal(tx as any, {
        companyId: 'company-1',
        dealId: 'deal-1',
        actorId: null,
      });

      expect(tx.task.updateMany).toHaveBeenCalled();
      expect(tx.activity.createMany).not.toHaveBeenCalled();
    });

    it('writes nothing when the deal has no open tasks', async () => {
      const { service } = build();
      const tx = db([]);

      await expect(
        service.cancelOpenTasksForDeal(tx as any, {
          companyId: 'company-1',
          dealId: 'deal-1',
          actorId: 'head-1',
        }),
      ).resolves.toBe(0);
      expect(tx.task.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('handOverOpenTasks', () => {
    function db(tasks: { id: string; title: string }[]) {
      return {
        task: {
          findMany: jest.fn().mockResolvedValue(tasks),
          updateMany: jest.fn().mockResolvedValue({ count: tasks.length }),
        },
        user: {
          findUniqueOrThrow: jest
            .fn()
            .mockResolvedValue({ branchId: 'branch-1' }),
        },
        activity: {
          createMany: jest.fn().mockResolvedValue({ count: tasks.length }),
        },
      };
    }
    const params = {
      companyId: 'company-1',
      actorId: 'head-1',
      link: { dealId: 'deal-1' },
      fromUserId: 'old',
      toUserId: 'new',
    };

    it("moves only the previous manager's open tasks on that deal, and logs each move", async () => {
      const { service } = build();
      const tx = db([
        { id: 't1', title: 'Call' },
        { id: 't2', title: 'Confirm documents' },
      ]);

      const moved = await service.handOverOpenTasks(tx as any, params);

      expect(tx.task.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            companyId: 'company-1',
            dealId: 'deal-1',
            assignedToId: 'old',
            deletedAt: null,
            status: { in: ['TODO', 'IN_PROGRESS'] },
          },
        }),
      );
      expect(tx.task.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['t1', 't2'] } },
        data: { assignedToId: 'new', branchId: 'branch-1' },
      });
      expect(tx.activity.createMany.mock.calls[0][0].data).toHaveLength(2);
      expect(moved).toHaveLength(2);
    });

    it('with `standalone`, moves only the tasks tied to no lead or deal (SH-5)', async () => {
      const { service } = build();
      const tx = db([{ id: 't1', title: 'Weekly report' }]);

      await service.handOverOpenTasks(tx as any, {
        ...params,
        link: { standalone: true },
      });

      expect(tx.task.findMany.mock.calls[0][0].where).toEqual(
        expect.objectContaining({
          leadId: null,
          dealId: null,
          assignedToId: 'old',
        }),
      );
      expect(tx.activity.createMany.mock.calls[0][0].data[0].metadata).toEqual(
        expect.objectContaining({ leadId: null, dealId: null }),
      );
    });

    it('does nothing when there was no previous manager or it is the same person', async () => {
      const { service } = build();
      const tx = db([{ id: 't1', title: 'Call' }]);

      await expect(
        service.handOverOpenTasks(tx as any, { ...params, fromUserId: null }),
      ).resolves.toEqual([]);
      await expect(
        service.handOverOpenTasks(tx as any, { ...params, fromUserId: 'new' }),
      ).resolves.toEqual([]);
      expect(tx.task.findMany).not.toHaveBeenCalled();
    });

    it('writes nothing when the previous manager holds no open tasks on it', async () => {
      const { service } = build();
      const tx = db([]);

      await service.handOverOpenTasks(tx as any, params);

      expect(tx.task.updateMany).not.toHaveBeenCalled();
      expect(tx.activity.createMany).not.toHaveBeenCalled();
    });
  });
});
