const { pool } = require("../db/pool");

async function getNextBatchNo(slotId, client = pool) {
  const { rows } = await client.query(
    `select coalesce(max(batch_no), 0)::int + 1 as "nextBatchNo"
     from slot_offers
     where slot_id = $1`,
    [slotId]
  );
  return rows[0].nextBatchNo;
}

async function createOffer(
  { slotId, waitingListEntryId, patientId, batchNo, expiresAt },
  client = pool
) {
  const { rows } = await client.query(
    `insert into slot_offers (
       slot_id,
       waiting_list_entry_id,
       patient_id,
       batch_no,
       expires_at
     )
     values ($1, $2, $3, $4, $5)
     returning id,
               slot_id as "slotId",
               waiting_list_entry_id as "waitingListEntryId",
               patient_id as "patientId",
               batch_no as "batchNo",
               status,
               offered_at as "offeredAt",
               expires_at as "expiresAt"`,
    [slotId, waitingListEntryId, patientId, batchNo, expiresAt]
  );
  return rows[0];
}

async function listByPatient(patientId) {
  const { rows } = await pool.query(
    `select so.id,
            so.slot_id as "slotId",
            so.waiting_list_entry_id as "waitingListEntryId",
            so.batch_no as "batchNo",
            so.status,
            so.offered_at as "offeredAt",
            so.expires_at as "expiresAt",
            so.responded_at as "respondedAt",
            so.created_appointment_id as "createdAppointmentId",
            s.date::text as date,
            to_char(s.start_time, 'HH24:MI') as "startTime",
            to_char(s.end_time, 'HH24:MI') as "endTime",
            s.status as "slotStatus",
            d.id as "doctorId",
            d.name as "doctorName",
            d.title as "doctorTitle",
            d.room,
            sp.name as specialization,
            w.visit_mode as "visitMode"
     from slot_offers so
     join slots s on s.id = so.slot_id
     join doctors d on d.id = s.doctor_id
     join specializations sp on sp.id = d.specialization_id
     join waiting_list_entries w on w.id = so.waiting_list_entry_id
     where so.patient_id = $1
     order by so.offered_at desc`,
    [patientId]
  );
  return rows;
}

async function findById(id, client = pool) {
  const { rows } = await client.query(
    `select so.id,
            so.slot_id as "slotId",
            so.waiting_list_entry_id as "waitingListEntryId",
            so.patient_id as "patientId",
            so.batch_no as "batchNo",
            so.status,
            so.offered_at as "offeredAt",
            so.expires_at as "expiresAt",
            so.responded_at as "respondedAt",
            so.created_appointment_id as "createdAppointmentId",
            w.visit_mode as "visitMode",
            w.status as "waitingListStatus"
     from slot_offers so
     join waiting_list_entries w on w.id = so.waiting_list_entry_id
     where so.id = $1`,
    [id]
  );
  return rows[0] || null;
}

async function markAccepted(id, createdAppointmentId, client = pool) {
  const { rows } = await client.query(
    `update slot_offers
     set status = 'accepted',
         responded_at = now(),
         created_appointment_id = $2
     where id = $1
     returning id, status, responded_at as "respondedAt", created_appointment_id as "createdAppointmentId"`,
    [id, createdAppointmentId]
  );
  return rows[0] || null;
}

async function markDeclined(id, client = pool) {
  const { rows } = await client.query(
    `update slot_offers
     set status = 'declined',
         responded_at = now()
     where id = $1
     returning id, status, responded_at as "respondedAt"`,
    [id]
  );
  return rows[0] || null;
}

async function supersedeOtherPendingOffers(slotId, acceptedOfferId, client = pool) {
  await client.query(
    `update slot_offers
     set status = 'superseded',
         responded_at = now()
     where slot_id = $1
       and id <> $2
       and status = 'pending'`,
    [slotId, acceptedOfferId]
  );
}

async function expireOverdueOffers(client = pool) {
  const { rows } = await client.query(
    `update slot_offers
     set status = 'expired'
     where status = 'pending'
       and expires_at <= now()
     returning id, slot_id as "slotId"`
  );
  return rows;
}

async function getOverviewForStaff() {
  const { rows } = await pool.query(
    `select s.id as "slotId",
            s.date::text as date,
            to_char(s.start_time, 'HH24:MI') as "startTime",
            to_char(s.end_time, 'HH24:MI') as "endTime",
            s.status as "slotStatus",
            d.name as "doctorName",
            sp.name as specialization,
            count(so.id)::int as "totalOffers",
            count(*) filter (where so.status = 'pending')::int as "pendingOffers",
            count(*) filter (where so.status = 'accepted')::int as "acceptedOffers",
            count(*) filter (where so.status = 'declined')::int as "declinedOffers",
            count(*) filter (where so.status = 'expired')::int as "expiredOffers"
     from slots s
     join doctors d on d.id = s.doctor_id
     join specializations sp on sp.id = d.specialization_id
     join slot_offers so on so.slot_id = s.id
     group by s.id, d.name, sp.name
     order by s.date asc, s.start_time asc`
  );
  return rows;
}

module.exports = {
  getNextBatchNo,
  createOffer,
  listByPatient,
  findById,
  markAccepted,
  markDeclined,
  supersedeOtherPendingOffers,
  expireOverdueOffers,
  getOverviewForStaff,
};
