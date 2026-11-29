import { describe, expect, it, vi } from 'vitest';
import { createNotificationService } from '../../../src/services/notifications/notification.service.js';
import { NOTIFICATION_TYPE as N } from '../../../src/constants/notifications/notification.js';

const USER = { _id: '507f1f77bcf86cd799439011' };
const NOTIF_ID = '507f1f77bcf86cd799439022';

const build = (overrides = {}) => {
  const notificationRepository = {
    create: vi.fn(async (data) => ({ _id: NOTIF_ID, ...data, read: false })),
    findPageByUser: vi.fn(async () => ({
      items: [{ _id: NOTIF_ID, type: N.REPORT_TREATED, message: 'ok', read: false }],
      total: 1,
      unread: 1,
    })),
    markRead: vi.fn(async () => ({ _id: NOTIF_ID, read: true })),
    markAllRead: vi.fn(async () => ({ modifiedCount: 2 })),
    ...overrides.notificationRepository,
  };
  const logger = { error: vi.fn() };
  const service = createNotificationService({ notificationRepository, logger });
  return { service, notificationRepository, logger };
};

describe('createNotificationService', () => {
  it('refuses to be built without the repository', () => {
    expect(() => createNotificationService({})).toThrow('notificationRepository is required');
  });

  describe('notify', () => {
    it('creates a notification', async () => {
      const { service, notificationRepository } = build();

      await service.notify(USER._id, N.REPORT_TREATED, 'Your report has been treated.');

      expect(notificationRepository.create).toHaveBeenCalledWith({
        user: USER._id,
        type: N.REPORT_TREATED,
        message: 'Your report has been treated.',
        correspondence: undefined,
      });
    });

    it('never throws when the repository fails (logs instead)', async () => {
      const { service, logger } = build({
        notificationRepository: {
          create: vi.fn(async () => {
            throw new Error('db down');
          }),
        },
      });

      await expect(service.notify(USER._id, N.REPORT_TREATED, 'msg')).resolves.toBeUndefined();
      expect(logger.error).toHaveBeenCalled();
    });
  });

  describe('listMine', () => {
    it('returns the page and unread count', async () => {
      const { service, notificationRepository } = build();

      const result = await service.listMine(USER, { page: 2, limit: 10, unreadOnly: true });

      expect(notificationRepository.findPageByUser).toHaveBeenCalledWith(USER._id, {
        unreadOnly: true,
        skip: 10,
        limit: 10,
      });
      expect(result).toMatchObject({ page: 2, limit: 10, total: 1, unread: 1 });
      expect(result.items).toHaveLength(1);
    });
  });

  describe('markRead', () => {
    it('marks one notification as read', async () => {
      const { service, notificationRepository } = build();

      const n = await service.markRead(USER, NOTIF_ID);

      expect(notificationRepository.markRead).toHaveBeenCalledWith(USER._id, NOTIF_ID);
      expect(n.read).toBe(true);
    });

    it('answers 404 when the notification does not belong to the user', async () => {
      const { service } = build({
        notificationRepository: { markRead: vi.fn(async () => null) },
      });

      await expect(service.markRead(USER, NOTIF_ID)).rejects.toMatchObject({ statusCode: 404 });
    });
  });

  describe('markAllRead', () => {
    it('marks every unread notification of the user', async () => {
      const { service, notificationRepository } = build();

      await service.markAllRead(USER);

      expect(notificationRepository.markAllRead).toHaveBeenCalledWith(USER._id);
    });
  });
});
