import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Report } from '../../../src/models/admin/report.model.js';
import { Declaration } from '../../../src/models/declarations/declaration.model.js';
import { Notification } from '../../../src/models/notifications/notification.model.js';
import { User } from '../../../src/models/users/user.model.js';
import { buildTestApp } from '../../helpers/build-test-app.js';
import { clearTestDb, connectTestDb, disconnectTestDb } from '../../helpers/test-db.js';

const URL = '/api/v1/notifications';
const PASSWORD = 'Secret123';

describe('notifications (real database)', () => {
  let ctx;
  let admin;
  let sara;
  let omar;

  const auth = (user) => `Bearer ${ctx.tokenService.signAccessToken(user)}`;
  const createUser = async (username, extra = {}) =>
    User.create({
      username,
      email: `${username}@isamm.uma.tn`,
      password: await ctx.passwordHasher.hash(PASSWORD),
      isEmailVerified: true,
      ...extra,
    });
  const declare = (owner) =>
    Declaration.create({
      title: 'Black backpack',
      type: 'lost',
      description: 'Black Nike backpack with a red keychain.',
      date: new Date('2026-10-12T00:00:00Z'),
      location: 'Main library, 2nd floor',
      category: 'wallet_bag',
      attributes: { brand: 'Nike' },
      owner: owner._id,
    });
  const notify = (user, extra = {}) =>
    Notification.create({ user: user._id, type: 'report_treated', message: 'Hello', ...extra });
  const list = (user, query = '') =>
    request(ctx.app).get(`${URL}${query}`).set('Authorization', auth(user));

  beforeAll(async () => {
    await connectTestDb();
    await Promise.all([User.init(), Declaration.init(), Report.init(), Notification.init()]);
    ctx = buildTestApp();
  });
  afterAll(disconnectTestDb);
  beforeEach(async () => {
    await clearTestDb();
    admin = await createUser('admin', { role: 'admin' });
    sara = await createUser('sara.k');
    omar = await createUser('omar.b');
  });

  it('refuses a request without token', async () => {
    expect((await request(ctx.app).get(URL)).status).toBe(401);
  });

  it('lists only my notifications and filters the unread ones', async () => {
    await notify(sara);
    await notify(sara, { read: true });
    await notify(omar);

    expect((await list(sara)).body).toMatchObject({ total: 2, unread: 1 });
    expect((await list(sara, '?unreadOnly=true')).body.items).toHaveLength(1);
  });

  it('rejects invalid input with 400', async () => {
    expect((await list(sara, '?limit=500')).status).toBe(400);
    expect((await list(sara, '?foo=1')).status).toBe(400);
    const res = await request(ctx.app).patch(`${URL}/abc/read`).set('Authorization', auth(sara));
    expect(res.status).toBe(400);
  });

  it('marks my notification as read, never someone else notification', async () => {
    const n = await notify(sara);
    const mark = (user) =>
      request(ctx.app).patch(`${URL}/${n._id}/read`).set('Authorization', auth(user));

    expect((await mark(omar)).status).toBe(404);
    expect((await mark(sara)).body.notification.read).toBe(true);
  });

  it('marks all my notifications as read', async () => {
    await notify(sara);
    await notify(omar);

    const res = await request(ctx.app).post(`${URL}/read-all`).set('Authorization', auth(sara));

    expect(res.status).toBe(204);
    expect((await list(sara)).body.unread).toBe(0);
    expect((await list(omar)).body.unread).toBe(1);
  });

  it.each(['treated', 'dismissed'])('notifies the reporter when a report is %s', async (status) => {
    const declaration = await declare(sara);
    const report = await Report.create({
      declaration: declaration._id,
      reporter: omar._id,
      reason: 'duplicate',
    });

    const res = await request(ctx.app)
      .patch(`/api/v1/admin/reports/${report._id}`)
      .set('Authorization', auth(admin))
      .send({ status });

    expect(res.status).toBe(200);
    const { items } = (await list(omar)).body;
    expect(items).toHaveLength(1);
    expect(items[0].type).toBe('report_treated');
  });

  it('notifies the owner when an admin hides then restores a declaration', async () => {
    const declaration = await declare(sara);
    const moderate = (action) =>
      request(ctx.app)
        .post(`/api/v1/admin/declarations/${declaration._id}/${action}`)
        .set('Authorization', auth(admin))
        .send({ reason: 'Checking content' });

    expect((await moderate('hide')).status).toBe(200);
    expect((await moderate('restore')).status).toBe(200);

    const moderated = await Notification.find({ user: sara._id, type: 'declaration_moderated' });
    expect(moderated).toHaveLength(2);
  });

  it('removes the notifications of a deleted account', async () => {
    await notify(sara);

    const res = await request(ctx.app)
      .delete('/api/v1/users/me')
      .set('Authorization', auth(sara))
      .send({ password: PASSWORD });

    expect(res.status).toBe(204);
    expect(await Notification.countDocuments({ user: sara._id })).toBe(0);
  });
});
