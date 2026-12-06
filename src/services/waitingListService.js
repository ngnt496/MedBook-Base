const { pool } = require("../db/pool");
const { httpError } = require("../errors");
const { toInt, required } = require("../utils/validate");
const {
  MAX_ACTIVE_WAITING_ENTRIES_PER_PATIENT,
  getDynamicOfferPolicy,
} = require("../config/waitingListConfig");
const waitingListRepo = require("../repositories/waitingListRepository");
const slotOfferRepo = require("../repositories/slotOfferRepository");

const VALID_VISIT_MODES = new Set(["in_person", "online"]);
const VALID_PERIODS = new Set(["morning", "afternoon", "evening", "any"]);

async function fetchSlotWithDetails(slotId, client = pool, { forUpdate = false } = {}) {
  const lockClause = forUpdate ? "for update of s" : "";
  const { rows } = await client.query(
    `select s.id,
            s.doctor_id as "doctorId",
            d.specialization_id as "specializationId",
            s.date::text as date,
            to_char(s.start_time, 'HH24:MI:SS') as "startTime",
            to_char(s.end_time, 'HH24:MI:SS') as "endTime",
            s.status
     from slots s
     join doctors d on d.id = s.doctor_id
     where s.id = $1
     ${lockClause}`,
    [slotId]
  );
  return rows[0] || null;
}

function computeHoursUntilSlot(dateStr, startTimeStr) {
  const slotDateTime = new Date(`${dateStr}T${startTimeStr}`);
  const diffMs = slotDateTime.getTime() - Date.now();
  return Math.max(0, diffMs / (1000 * 60 * 60));
}

async function createEntry({
  patientId,
  specializationId,
  doctorId,
  visitMode,
  preferredDateFrom,
  preferredDateTo,
  preferredPeriod = "any",
  priorityLevel = 0,
}) {
  const parsedSpecId = toInt(required(specializationId, "specializationId"));
  if (!parsedSpecId) {
    throw httpError(400, "specializationId không hợp lệ");
  }

  required(visitMode, "visitMode");
  if (!VALID_VISIT_MODES.has(visitMode)) {
    throw httpError(400, "visitMode phải là in_person hoặc online");
  }

  required(preferredDateFrom, "preferredDateFrom");
  required(preferredDateTo, "preferredDateTo");

  if (preferredDateTo < preferredDateFrom) {
    throw httpError(400, "preferredDateTo phải lớn hơn hoặc bằng preferredDateFrom");
  }

  const todayStr = new Date().toISOString().slice(0, 10);
  if (preferredDateTo < todayStr) {
    throw httpError(400, "Khoảng ngày chờ không được nằm hoàn toàn trong quá khứ");
  }

  const period = preferredPeriod || "any";
  if (!VALID_PERIODS.has(period)) {
    throw httpError(400, "preferredPeriod không hợp lệ");
  }

  const specCheck = await pool.query("select id from specializations where id = $1", [parsedSpecId]);
  if (specCheck.rowCount === 0) {
    throw httpError(404, "Không tìm thấy chuyên khoa");
  }

  let parsedDoctorId = null;
  if (doctorId !== undefined && doctorId !== null && doctorId !== "") {
    parsedDoctorId = toInt(doctorId);
    if (!parsedDoctorId) {
      throw httpError(400, "doctorId không hợp lệ");
    }
    const docCheck = await pool.query(
      "select id, specialization_id as \"specializationId\" from doctors where id = $1",
      [parsedDoctorId]
    );
    if (docCheck.rowCount === 0) {
      throw httpError(404, "Không tìm thấy bác sĩ");
    }
    if (docCheck.rows[0].specializationId !== parsedSpecId) {
      throw httpError(400, "Bác sĩ không thuộc chuyên khoa đã chọn");
    }
  }

  const activeCount = await waitingListRepo.countActiveByPatient(patientId);
  if (activeCount >= MAX_ACTIVE_WAITING_ENTRIES_PER_PATIENT) {
    throw httpError(
      409,
      `Bạn đã đạt giới hạn tối đa ${MAX_ACTIVE_WAITING_ENTRIES_PER_PATIENT} yêu cầu chờ đang hoạt động`
    );
  }

  return waitingListRepo.createEntry({
    patientId,
    specializationId: parsedSpecId,
    doctorId: parsedDoctorId,
    visitMode,
    preferredDateFrom,
    preferredDateTo,
    preferredPeriod: period,
    priorityLevel: Number.isInteger(priorityLevel) ? priorityLevel : 0,
  });
}

async function listMyEntries(patientId) {
  return waitingListRepo.listByPatient(patientId);
}

async function cancelEntry({ entryId, patientId }) {
  const id = toInt(entryId);
  if (!id) throw httpError(400, "ID yêu cầu chờ không hợp lệ");

  const entry = await waitingListRepo.findById(id);
  if (!entry) throw httpError(404, "Không tìm thấy yêu cầu chờ");
  if (entry.patientId !== patientId) throw httpError(403, "Không đủ quyền");
  if (entry.status !== "active") {
    throw httpError(409, "Chỉ có thể huỷ yêu cầu chờ đang hoạt động");
  }

  return waitingListRepo.updateStatus(id, "cancelled");
}

async function listCandidatesForSlot(slotId) {
  const id = toInt(slotId);
  if (!id) throw httpError(400, "slotId không hợp lệ");

  const slot = await fetchSlotWithDetails(id);
  if (!slot) throw httpError(404, "Không tìm thấy slot");
  if (slot.status !== "available") {
    throw httpError(409, "Slot không còn khả dụng để điều phối");
  }

  const candidates = await waitingListRepo.findMatchingCandidatesForSlot(slot);
  const hoursUntilSlot = computeHoursUntilSlot(slot.date, slot.startTime);
  const policy = getDynamicOfferPolicy(hoursUntilSlot);

  return {
    slot,
    policy,
    candidates,
  };
}

async function sendBatchOffers({ slotId, limit }) {
  const id = toInt(slotId);
  if (!id) throw httpError(400, "slotId không hợp lệ");

  const client = await pool.connect();
  try {
    await client.query("begin");

    const slot = await fetchSlotWithDetails(id, client, { forUpdate: true });
    if (!slot) throw httpError(404, "Không tìm thấy slot");
    if (slot.status !== "available") {
      throw httpError(409, "Slot không còn khả dụng để gửi đề xuất");
    }

    const candidates = await waitingListRepo.findMatchingCandidatesForSlot(slot, client);
    if (candidates.length === 0) {
      await client.query("commit");
      return { batchNo: null, offers: [] };
    }

    const hoursUntilSlot = computeHoursUntilSlot(slot.date, slot.startTime);
    const policy = getDynamicOfferPolicy(hoursUntilSlot);
    const batchSize = toInt(limit) || policy.batchSize;
    const selected = candidates.slice(0, Math.max(1, batchSize));

    const batchNo = await slotOfferRepo.getNextBatchNo(id, client);
    const expiresAt = new Date(Date.now() + policy.ttlMinutes * 60 * 1000);

    const offers = [];
    for (const candidate of selected) {
      const offer = await slotOfferRepo.createOffer(
        {
          slotId: id,
          waitingListEntryId: candidate.waitingListEntryId,
          patientId: candidate.patientId,
          batchNo,
          expiresAt,
        },
        client
      );
      offers.push(offer);
    }

    await client.query("commit");
    return { batchNo, policy, offers };
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}

async function listMyOffers(patientId) {
  return slotOfferRepo.listByPatient(patientId);
}

async function acceptOffer({ offerId, patientId }) {
  const id = toInt(offerId);
  if (!id) throw httpError(400, "offerId không hợp lệ");

  const client = await pool.connect();
  try {
    await client.query("begin");

    const offer = await slotOfferRepo.findById(id, client);
    if (!offer) throw httpError(404, "Không tìm thấy đề xuất");
    if (offer.patientId !== patientId) throw httpError(403, "Không đủ quyền");

    const slot = await fetchSlotWithDetails(offer.slotId, client, { forUpdate: true });
    if (!slot) throw httpError(404, "Không tìm thấy slot");

    if (offer.status !== "pending") {
      throw httpError(409, "Đề xuất không còn ở trạng thái chờ phản hồi");
    }
    if (new Date(offer.expiresAt) <= new Date()) {
      throw httpError(409, "Đề xuất đã hết hạn phản hồi");
    }
    if (offer.waitingListStatus !== "active") {
      throw httpError(409, "Yêu cầu chờ không còn hiệu lực");
    }
    if (slot.status !== "available") {
      throw httpError(409, "Slot đã có người khác đặt trước");
    }

    const overlapCheck = await client.query(
      `select 1
       from appointments a
       join slots s2 on s2.id = a.slot_id
       where a.patient_id = $1
         and a.status in ('booked', 'confirmed')
         and s2.date = $2::date
         and s2.start_time < $4::time
         and s2.end_time > $3::time
       limit 1`,
      [patientId, slot.date, slot.startTime, slot.endTime]
    );
    if (overlapCheck.rowCount > 0) {
      throw httpError(409, "Bạn đã có lịch hẹn khác trùng khung giờ này");
    }

    const apptRes = await client.query(
      `insert into appointments (patient_id, slot_id, status, type)
       values ($1, $2, 'booked', $3)
       returning id, patient_id as "patientId", slot_id as "slotId", status, type, created_at as "createdAt"`,
      [patientId, slot.id, offer.visitMode || "in_person"]
    );
    const appointment = apptRes.rows[0];

    await client.query(`update slots set status = 'booked' where id = $1`, [slot.id]);
    const updatedOffer = await slotOfferRepo.markAccepted(id, appointment.id, client);
    await waitingListRepo.updateStatus(offer.waitingListEntryId, "matched", client);
    await slotOfferRepo.supersedeOtherPendingOffers(slot.id, id, client);

    await client.query("commit");
    return { appointment, offer: updatedOffer };
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}

async function declineOffer({ offerId, patientId }) {
  const id = toInt(offerId);
  if (!id) throw httpError(400, "offerId không hợp lệ");

  const offer = await slotOfferRepo.findById(id);
  if (!offer) throw httpError(404, "Không tìm thấy đề xuất");
  if (offer.patientId !== patientId) throw httpError(403, "Không đủ quyền");
  if (offer.status !== "pending") {
    throw httpError(409, "Đề xuất không còn ở trạng thái chờ phản hồi");
  }

  return slotOfferRepo.markDeclined(id);
}

async function getOffersOverview() {
  return slotOfferRepo.getOverviewForStaff();
}

async function expireOverdueOffers() {
  return slotOfferRepo.expireOverdueOffers();
}

module.exports = {
  createEntry,
  listMyEntries,
  cancelEntry,
  listCandidatesForSlot,
  sendBatchOffers,
  listMyOffers,
  acceptOffer,
  declineOffer,
  getOffersOverview,
  expireOverdueOffers,
};
