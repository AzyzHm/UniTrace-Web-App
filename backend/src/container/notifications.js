import { registerNotificationListeners } from '../events/notifications/notification-listeners.js';

// The notification service is built by the matching container; only the listeners are added here.
export function buildNotifications({ common, matching }) {
  const { eventBus, logger } = common;
  const { notificationService } = matching.services;

  registerNotificationListeners({ eventBus, notificationService, logger });
}
