import { EVENTS } from '../../constants/common/events.js';
import { ROLES } from '../../constants/common/roles.js';
import { NOTIFICATION_TYPE as N } from '../../constants/notifications/notification.js';

/**
 * Listens to domain events and creates in-app notifications.
 * Handles report.treated, admin moderation and account deletion. Matching notifications are
 * sent directly from the correspondence / matching services.
 */
const MODERATION_MESSAGES = {
  hidden: 'One of your declarations was hidden by an administrator.',
  deleted: 'One of your declarations was deleted by an administrator.',
};
const RESTORED_MESSAGE = 'One of your declarations was restored by an administrator.';

export function registerNotificationListeners({ eventBus, notificationService, logger }) {
  if (!eventBus || !notificationService) {
    throw new Error(
      'registerNotificationListeners(): eventBus and notificationService are required',
    );
  }

  const offs = [
    eventBus.on(EVENTS.REPORT_TREATED, async ({ reporterId, status }) => {
      try {
        if (!reporterId) return;

        const message =
          status === 'treated'
            ? 'Your report has been treated by an administrator.'
            : 'Your report has been reviewed and dismissed by an administrator.';

        await notificationService.notify(reporterId, N.REPORT_TREATED, message);
      } catch (err) {
        logger?.error({ err }, 'Notification listener failed: report.treated');
      }
    }),
    eventBus.on(EVENTS.DECLARATION_STATUS_CHANGED, async ({ ownerId, from, to, actor }) => {
      if (actor !== ROLES.ADMIN) return;
      const message = MODERATION_MESSAGES[to] ?? (from === 'hidden' ? RESTORED_MESSAGE : null);
      if (message) await notificationService.notify(ownerId, N.DECLARATION_MODERATED, message);
    }),
    eventBus.on(EVENTS.USER_DELETED, ({ userId }) => notificationService.removeAllForUser(userId)),
  ];

  return () => offs.forEach((off) => off());
}
