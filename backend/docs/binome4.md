# Binôme 4: administration, moderation, statistics and notifications

## Scope

- Reports, declaration moderation, user management and statistics.

- In-app notifications.

- No frontend and no user suspension action: the features are demonstrated with Postman.

The endpoints, request bodies and error codes of the administration are in [admin-api.md](admin-api.md). Notifications are also described in Swagger.

## Design choices

| Choice                                                                        | Why                                                               |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Reports are separate documents with a status (`open`, `treated`, `dismissed`) | A report keeps its history after it is closed                     |
| One open report per user and per declaration, never on your own               | Avoids spam and duplicates                                        |
| Admins can hide instead of deleting                                           | Hiding can be undone, so a legitimate declaration can be restored |
| Moderation actions need a reason and are written to an audit log              | We know who did what and why                                      |
| An admin cannot delete their own account or another admin                     | Avoids losing administrator access by mistake                     |
| Statistics use MongoDB aggregations                                           | Documents are counted in the database, not loaded into Node       |
| Correspondences are counted from their own collection                         | A declaration status does not tell how many matches exist         |

## Notifications

| Event                                             | Type                      | Who is notified                                |
| ------------------------------------------------- | ------------------------- | ---------------------------------------------- |
| A match is found                                  | `new_correspondence`      | Both owners                                    |
| A match is accepted                               | `correspondence_accepted` | The other owner                                |
| A match is refused                                | `correspondence_refused`  | The other owner                                |
| Verification is requested                         | `verification_requested`  | The other owner                                |
| A handover is confirmed                           | `object_recovered`        | The other owner, then both when both confirmed |
| A match is closed                                 | `correspondence_closed`   | Both owners                                    |
| A report is treated or dismissed                  | `report_treated`          | The author of the report                       |
| An admin hides, deletes or restores a declaration | `declaration_moderated`   | The owner of the declaration                   |

### How they are created

- Matching services call the notification service directly.

- Report treatment, admin moderation and account deletion go through the event bus: `events/notifications/notification-listeners.js` reacts to the event. The admin services do not depend on notifications.

- A notification that cannot be saved is logged and does not make the action fail.

### Storage and reading

Each notification is a MongoDB document with `user`, `type`, `message`, `read`, `createdAt` and, for matches, `correspondence`. An index on `user`, `read` and `createdAt` serves the list.

| Route                                                       | Effect                                                  |
| ----------------------------------------------------------- | ------------------------------------------------------- |
| `GET /api/v1/notifications?page=1&limit=20&unreadOnly=true` | Lists my notifications, newest first (`limit` up to 50) |
| `PATCH /api/v1/notifications/:id/read`                      | Marks one of my notifications as read                   |
| `POST /api/v1/notifications/read-all`                       | Marks all my notifications as read                      |

All three need a logged-in user. Nobody can read or change another user's notifications: marking one returns `404`. When an account is deleted, its notifications are deleted.

## Tests and demonstration

Run `npm test` inside `backend/`. The Postman collection is `docs/unitrace.postman_collection.json`.
