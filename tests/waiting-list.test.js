const test = require("node:test");
const assert = require("node:assert/strict");
const { app, pool, migrateAndSeed } = require("../server");

let server;
let baseUrl;

async function api(path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
  const body = await response.json().catch(() => ({}));
  return { status: response.status, body };
}

test.before(async () => {
  await migrateAndSeed({ force: true });
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      const { port } = server.address();
      baseUrl = `http://127.0.0.1:${port}`;
      resolve();
    });
  });
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  await pool.end();
});

test("patient can create, list, and cancel a waiting list entry", async () => {
  const specsRes = await api("/api/specializations", {
    headers: { "x-demo-user-id": "1" },
  });
  assert.equal(specsRes.status, 200);
  const specId = specsRes.body.data[0].id;

  const today = new Date().toISOString().slice(0, 10);
  const nextWeek = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);

  const createRes = await api("/api/waiting-list", {
    method: "POST",
    headers: { "x-demo-user-id": "1" },
    body: JSON.stringify({
      specializationId: specId,
      visitMode: "in_person",
      preferredDateFrom: today,
      preferredDateTo: nextWeek,
      preferredPeriod: "any",
    }),
  });
  assert.equal(createRes.status, 201);
  assert.equal(createRes.body.data.status, "active");

  const listRes = await api("/api/waiting-list/me", {
    headers: { "x-demo-user-id": "1" },
  });
  assert.equal(listRes.status, 200);
  assert.ok(listRes.body.data.some((e) => e.id === createRes.body.data.id));

  const cancelRes = await api(`/api/waiting-list/${createRes.body.data.id}`, {
    method: "DELETE",
    headers: { "x-demo-user-id": "1" },
  });
  assert.equal(cancelRes.status, 200);
  assert.equal(cancelRes.body.data.status, "cancelled");
});

test("staff can view ranked candidates, send batch offers, and patient can accept atomically", async () => {
  const slotsRes = await api("/api/slots/available", {
    headers: { "x-demo-user-id": "2" },
  });
  assert.equal(slotsRes.status, 200);
  const slot = slotsRes.body.data[0];

  const doctorsRes = await api("/api/doctors", {
    headers: { "x-demo-user-id": "2" },
  });
  const doctor = doctorsRes.body.data.find((d) => d.id === slot.doctorId);

  const createRes = await api("/api/waiting-list", {
    method: "POST",
    headers: { "x-demo-user-id": "2" },
    body: JSON.stringify({
      specializationId: doctor.specializationId,
      doctorId: doctor.id,
      visitMode: "in_person",
      preferredDateFrom: slot.date,
      preferredDateTo: slot.date,
      preferredPeriod: "any",
    }),
  });
  assert.equal(createRes.status, 201);

  const candidatesRes = await api(`/api/staff/slots/${slot.id}/candidates`, {
    headers: { "x-demo-user-id": "6" },
  });
  assert.equal(candidatesRes.status, 200);
  assert.ok(candidatesRes.body.data.candidates.length >= 1);

  const offerRes = await api(`/api/staff/slots/${slot.id}/offers`, {
    method: "POST",
    headers: { "x-demo-user-id": "6" },
    body: JSON.stringify({}),
  });
  assert.equal(offerRes.status, 201);
  assert.ok(offerRes.body.data.offers.length >= 1);

  const myOffersRes = await api("/api/slot-offers/me", {
    headers: { "x-demo-user-id": "2" },
  });
  assert.equal(myOffersRes.status, 200);
  const pendingOffer = myOffersRes.body.data.find(
    (o) => o.slotId === slot.id && o.status === "pending"
  );
  assert.ok(pendingOffer);

  const acceptRes = await api(`/api/slot-offers/${pendingOffer.id}/accept`, {
    method: "POST",
    headers: { "x-demo-user-id": "2" },
  });
  assert.equal(acceptRes.status, 200);
  assert.equal(acceptRes.body.data.appointment.status, "booked");
  assert.equal(acceptRes.body.data.offer.status, "accepted");
});
