const { pool } = require("../db/pool");

async function countActiveByPatient(patientId, client = pool) {
  const { rows } = await client.query(
    `select count(*)::int as total
     from waiting_list_entries
     where patient_id = $1 and status = 'active'`,
    [patientId]
  );
  return rows[0].total;
}

async function createEntry(
  {
    patientId,
    specializationId,
    doctorId,
    visitMode,
    preferredDateFrom,
    preferredDateTo,
    preferredPeriod,
    priorityLevel = 0,
  },
  client = pool
) {
  const { rows } = await client.query(
    `insert into waiting_list_entries (
       patient_id,
       specialization_id,
       doctor_id,
       visit_mode,
       preferred_date_from,
       preferred_date_to,
       preferred_period,
       priority_level
     )
     values ($1, $2, $3, $4, $5, $6, $7, $8)
     returning id, patient_id as "patientId", specialization_id as "specializationId",
               doctor_id as "doctorId", visit_mode as "visitMode",
               preferred_date_from::text as "preferredDateFrom",
               preferred_date_to::text as "preferredDateTo",
               preferred_period as "preferredPeriod",
               priority_level as "priorityLevel",
               status, created_at as "createdAt", updated_at as "updatedAt"`,
    [
      patientId,
      specializationId,
      doctorId || null,
      visitMode,
      preferredDateFrom,
      preferredDateTo,
      preferredPeriod || "any",
      priorityLevel,
    ]
  );
  return rows[0];
}

async function listByPatient(patientId) {
  const { rows } = await pool.query(
    `select w.id,
            w.patient_id as "patientId",
            w.specialization_id as "specializationId",
            s.name as "specializationName",
            w.doctor_id as "doctorId",
            d.name as "doctorName",
            w.visit_mode as "visitMode",
            w.preferred_date_from::text as "preferredDateFrom",
            w.preferred_date_to::text as "preferredDateTo",
            w.preferred_period as "preferredPeriod",
            w.priority_level as "priorityLevel",
            w.status,
            w.created_at as "createdAt",
            w.updated_at as "updatedAt"
     from waiting_list_entries w
     join specializations s on s.id = w.specialization_id
     left join doctors d on d.id = w.doctor_id
     where w.patient_id = $1
     order by w.created_at desc`,
    [patientId]
  );
  return rows;
}

async function findById(id, client = pool) {
  const { rows } = await client.query(
    `select id,
            patient_id as "patientId",
            specialization_id as "specializationId",
            doctor_id as "doctorId",
            visit_mode as "visitMode",
            preferred_date_from::text as "preferredDateFrom",
            preferred_date_to::text as "preferredDateTo",
            preferred_period as "preferredPeriod",
            priority_level as "priorityLevel",
            status,
            created_at as "createdAt",
            updated_at as "updatedAt"
     from waiting_list_entries
     where id = $1`,
    [id]
  );
  return rows[0] || null;
}

async function updateStatus(id, status, client = pool) {
  const { rows } = await client.query(
    `update waiting_list_entries
     set status = $2, updated_at = now()
     where id = $1
     returning id, status, updated_at as "updatedAt"`,
    [id, status]
  );
  return rows[0] || null;
}

async function findMatchingCandidatesForSlot(slot, client = pool) {
  const { rows } = await client.query(
    `select w.id as "waitingListEntryId",
            w.patient_id as "patientId",
            p.name as "patientName",
            p.phone as "patientPhone",
            w.specialization_id as "specializationId",
            w.doctor_id as "doctorId",
            w.visit_mode as "visitMode",
            w.preferred_date_from::text as "preferredDateFrom",
            w.preferred_date_to::text as "preferredDateTo",
            w.preferred_period as "preferredPeriod",
            w.priority_level as "priorityLevel",
            w.created_at as "createdAt"
     from waiting_list_entries w
     join patients p on p.id = w.patient_id
     where w.status = 'active'
       and w.specialization_id = $1
       and (w.doctor_id is null or w.doctor_id = $2)
       and $3::date between w.preferred_date_from and w.preferred_date_to
       and (
         w.preferred_period is null
         or w.preferred_period = 'any'
         or (w.preferred_period = 'morning' and $4::time < '12:00:00'::time)
         or (w.preferred_period = 'afternoon' and $4::time >= '12:00:00'::time and $4::time < '18:00:00'::time)
         or (w.preferred_period = 'evening' and $4::time >= '18:00:00'::time)
       )
       and not exists (
         select 1
         from appointments a
         join slots s2 on s2.id = a.slot_id
         where a.patient_id = w.patient_id
           and a.status in ('booked', 'confirmed')
           and s2.date = $3::date
           and s2.start_time < $5::time
           and s2.end_time > $4::time
       )
       and not exists (
         select 1
         from slot_offers so
         where so.slot_id = $6
           and so.waiting_list_entry_id = w.id
           and so.status in ('pending', 'accepted', 'declined')
       )
     order by w.priority_level desc, w.created_at asc`,
    [
      slot.specializationId,
      slot.doctorId,
      slot.date,
      slot.startTime,
      slot.endTime,
      slot.id,
    ]
  );
  return rows;
}

module.exports = {
  countActiveByPatient,
  createEntry,
  listByPatient,
  findById,
  updateStatus,
  findMatchingCandidatesForSlot,
};
