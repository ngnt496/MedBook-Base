const test = require("node:test");
const assert = require("node:assert/strict");

const { getDynamicOfferPolicy } = require("../src/config/waitingListConfig");
const { pool } = require("../src/db/pool");
const waitingListRepo = require("../src/repositories/waitingListRepository");
const slotOfferRepo = require("../src/repositories/slotOfferRepository");
const waitingListService = require("../src/services/waitingListService");

test("getDynamicOfferPolicy scales batchSize and ttlMinutes by urgency", () => {
  assert.deepEqual(getDynamicOfferPolicy(2), { batchSize: 5, ttlMinutes: 15 });
  assert.deepEqual(getDynamicOfferPolicy(4), { batchSize: 5, ttlMinutes: 15 });
  assert.deepEqual(getDynamicOfferPolicy(12), { batchSize: 4, ttlMinutes: 30 });
  assert.deepEqual(getDynamicOfferPolicy(24), { batchSize: 4, ttlMinutes: 30 });
  assert.deepEqual(getDynamicOfferPolicy(48), { batchSize: 3, ttlMinutes: 60 });
});

test("createEntry validates required fields and date ranges", async () => {
  const today = new Date().toISOString().slice(0, 10);
  const nextWeek = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);

  await assert.rejects(
    () =>
      waitingListService.createEntry({
        patientId: 1,
        visitMode: "in_person",
        preferredDateFrom: today,
        preferredDateTo: nextWeek,
      }),
    { statusCode: 400 }
  );

  await assert.rejects(
    () =>
      waitingListService.createEntry({
        patientId: 1,
        specializationId: 1,
        visitMode: "invalid_mode",
        preferredDateFrom: today,
        preferredDateTo: nextWeek,
      }),
    { statusCode: 400 }
  );

  await assert.rejects(
    () =>
      waitingListService.createEntry({
        patientId: 1,
        specializationId: 1,
        visitMode: "online",
        preferredDateFrom: nextWeek,
        preferredDateTo: today,
      }),
    { statusCode: 400 }
  );

  await assert.rejects(
    () =>
      waitingListService.createEntry({
        patientId: 1,
        specializationId: 1,
        visitMode: "online",
        preferredDateFrom: "2020-01-01",
        preferredDateTo: "2020-01-02",
      }),
    { statusCode: 400 }
  );
});

test("createEntry rejects when patient reaches max active waiting entries", async (t) => {
  t.mock.method(pool, "query", async () => ({ rowCount: 1, rows: [{ id: 1 }] }));
  t.mock.method(waitingListRepo, "countActiveByPatient", async () => 2);

  const today = new Date().toISOString().slice(0, 10);
  const nextWeek = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);

  await assert.rejects(
    () =>
      waitingListService.createEntry({
        patientId: 1,
        specializationId: 1,
        visitMode: "in_person",
        preferredDateFrom: today,
        preferredDateTo: nextWeek,
      }),
    { statusCode: 409 }
  );
});

test("cancelEntry enforces ownership and active status", async (t) => {
  t.mock.method(waitingListRepo, "findById", async (id) => {
    if (id === 10) return { id: 10, patientId: 1, status: "active" };
    if (id === 11) return { id: 11, patientId: 2, status: "active" };
    if (id === 12) return { id: 12, patientId: 1, status: "cancelled" };
    return null;
  });
  t.mock.method(waitingListRepo, "updateStatus", async (id, status) => ({ id, status }));

  await assert.rejects(
    () => waitingListService.cancelEntry({ entryId: 999, patientId: 1 }),
    { statusCode: 404 }
  );
  await assert.rejects(
    () => waitingListService.cancelEntry({ entryId: 11, patientId: 1 }),
    { statusCode: 403 }
  );
  await assert.rejects(
    () => waitingListService.cancelEntry({ entryId: 12, patientId: 1 }),
    { statusCode: 409 }
  );

  const res = await waitingListService.cancelEntry({ entryId: 10, patientId: 1 });
  assert.deepEqual(res, { id: 10, status: "cancelled" });
});

test("declineOffer enforces ownership and pending status", async (t) => {
  t.mock.method(slotOfferRepo, "findById", async (id) => {
    if (id === 20) return { id: 20, patientId: 1, status: "pending" };
    if (id === 21) return { id: 21, patientId: 2, status: "pending" };
    if (id === 22) return { id: 22, patientId: 1, status: "accepted" };
    return null;
  });
  t.mock.method(slotOfferRepo, "markDeclined", async (id) => ({ id, status: "declined" }));

  await assert.rejects(
    () => waitingListService.declineOffer({ offerId: 999, patientId: 1 }),
    { statusCode: 404 }
  );
  await assert.rejects(
    () => waitingListService.declineOffer({ offerId: 21, patientId: 1 }),
    { statusCode: 403 }
  );
  await assert.rejects(
    () => waitingListService.declineOffer({ offerId: 22, patientId: 1 }),
    { statusCode: 409 }
  );

  const res = await waitingListService.declineOffer({ offerId: 20, patientId: 1 });
  assert.deepEqual(res, { id: 20, status: "declined" });
});
