import { state, labels } from "../state.js";
import { api, el, escapeHtml, today, toast, updateMetric } from "../api.js";
import {
  appointmentChip,
  empty,
  monogram,
  onClick,
  renderRail,
} from "../ui.js";

export async function loadSpecializations() {
  state.specializations = await api("/api/specializations");
  el("specializationFilter").innerHTML = [
    '<option value="">Tất cả chuyên khoa</option>',
    ...state.specializations.map(
      (item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}</option>`,
    ),
  ].join("");
}

export async function loadDoctors() {
  const params = new URLSearchParams();
  if (el("specializationFilter").value) {
    params.set("specializationId", el("specializationFilter").value);
  }
  if (el("doctorSearch").value.trim()) params.set("q", el("doctorSearch").value.trim());

  state.doctors = await api(`/api/doctors?${params.toString()}`);
  updateMetric("doctorMetric", state.doctors.length);
  updateMetric("staffDoctorMetric", state.doctors.length);
  updateMetric(
    "patientSlotMetric",
    state.doctors.reduce((sum, doctor) => sum + Number(doctor.availableSlots || 0), 0),
  );

  const list = el("doctorList");
  list.innerHTML = state.doctors.length
    ? state.doctors
        .map((doctor) => {
          const free = Number(doctor.availableSlots || 0);
          return `
            <article class="doctor">
              <span class="doctor-mono" aria-hidden="true">${escapeHtml(monogram(doctor.name))}</span>
              <div class="doctor-main">
                <span class="doctor-name">${escapeHtml(doctor.name)}</span>
                <p class="doctor-meta">${escapeHtml(doctor.specialization)} · Phòng ${escapeHtml(doctor.room)}</p>
              </div>
              <p class="doctor-slots num ${free ? "" : "is-empty"}">
                <b>${escapeHtml(free)}</b>giờ trống
              </p>
              <button class="btn btn--quiet btn--sm" data-doctor="${escapeHtml(doctor.id)}">
                Xem giờ
              </button>
            </article>
          `;
        })
        .join("")
    : empty("Không có bác sĩ nào khớp bộ lọc hiện tại.");

  onClick(list, "[data-doctor]", (button) => loadSlots(Number(button.dataset.doctor)));
}

export async function loadSlots(doctorId = state.selectedDoctorId) {
  if (!doctorId) return;
  state.selectedDoctorId = doctorId;

  const date = el("slotDate").value;
  const slots = await api(
    `/api/doctors/${doctorId}/slots${date ? `?date=${encodeURIComponent(date)}` : ""}`,
  );

  const doctor = state.doctors.find((item) => item.id === doctorId);
  el("slotHint").textContent = doctor
    ? `${doctor.name} · ${doctor.specialization} · Phòng ${doctor.room}`
    : "Khung giờ còn trống";

  const list = el("slotList");
  renderRail(list, slots, {
    emptyText: "Bác sĩ này không còn giờ trống cho lựa chọn hiện tại.",
    row: (slot) => ({
      state: "is-open",
      body: `
        <span class="rail-main">
          <span class="rail-title">${escapeHtml(slot.doctorName)}</span>
          <span class="rail-meta">Phòng ${escapeHtml(slot.room)} · ${escapeHtml(slot.specialization)}</span>
        </span>
        <span class="rail-actions">
          <button class="btn btn--primary btn--sm" data-book="${escapeHtml(slot.id)}">Giữ chỗ</button>
        </span>
      `,
    }),
  });

  onClick(list, "[data-book]", (button) => bookAppointment(Number(button.dataset.book)));
}

export async function bookAppointment(slotId) {
  await api("/api/appointments", {
    method: "POST",
    body: JSON.stringify({ slotId, type: el("appointmentType").value }),
  });
  toast("Đã giữ chỗ, chờ nhân viên xác nhận");
  await Promise.all([loadSlots(), loadMyAppointments(), loadDoctors()]);
}

export async function loadMyAppointments() {
  if (state.user.role !== "patient") return;

  const appointments = await api("/api/my-appointments");
  updateMetric(
    "myAppointmentMetric",
    appointments.filter((item) => item.status !== "cancelled").length,
  );

  const list = el("myAppointments");
  renderRail(list, appointments, {
    emptyText: "Bạn chưa có lịch hẹn nào. Chọn một bác sĩ để bắt đầu.",
    row: (item) => ({
      state:
        item.status === "cancelled"
          ? "is-off"
          : item.status === "confirmed"
            ? "is-done"
            : "is-pending",
      body: `
        <span class="rail-main">
          <span class="rail-title">${escapeHtml(item.doctorName)}</span>
          <span class="rail-meta">
            ${escapeHtml(item.specialization)} · Phòng ${escapeHtml(item.room)} · ${escapeHtml(labels[item.type])}
          </span>
        </span>
        <span class="rail-actions">
          ${appointmentChip(item.status)}
          ${
            item.status === "cancelled"
              ? ""
              : `<button class="btn btn--danger btn--sm" data-cancel="${escapeHtml(item.id)}">Hủy</button>`
          }
        </span>
      `,
    }),
  });

  onClick(list, "[data-cancel]", (button) => cancelAppointment(Number(button.dataset.cancel)));
}

export async function cancelAppointment(id) {
  await api(`/api/appointments/${id}/cancel`, { method: "POST", body: "{}" });
  toast("Đã hủy lịch hẹn");
  window.dispatchEvent(new CustomEvent("medbook:reload"));
}

/* ─────────────────────────────  Waiting List & Slot Offers  ───────────────────────────── */

export function populateWaitingListSelects() {
  const waitSpec = el("waitSpec");
  if (waitSpec) {
    waitSpec.innerHTML = (state.specializations || [])
      .map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)}</option>`)
      .join("");
  }
  const waitDoctor = el("waitDoctor");
  if (waitDoctor) {
    waitDoctor.innerHTML =
      `<option value="">Bất kỳ bác sĩ nào</option>` +
      (state.doctors || [])
        .map((d) => `<option value="${escapeHtml(d.id)}">${escapeHtml(d.name)} (${escapeHtml(d.specialization)})</option>`)
        .join("");
  }
  if (el("waitDateFrom") && !el("waitDateFrom").value) el("waitDateFrom").value = today();
  if (el("waitDateTo") && !el("waitDateTo").value) el("waitDateTo").value = today();
}

export async function loadMyWaitingList() {
  const entries = await api("/api/waiting-list/me");
  const container = el("myWaitingList");
  if (!container) return;
  if (!entries.length) {
    container.innerHTML = empty("Chưa có yêu cầu chờ nào.");
    return;
  }
  const periodMap = { any: "Bất kỳ", morning: "Sáng", afternoon: "Chiều", evening: "Tối" };
  container.innerHTML = `<ol class="rail">${entries
    .map((item) => {
      const stateClass =
        item.status === "active" ? "is-now" : item.status === "matched" ? "is-done" : "is-off";
      return `
        <li class="rail-row ${stateClass}">
          <span class="rail-time">
            <b>${escapeHtml(item.preferredDateFrom)}</b><i>${escapeHtml(item.preferredDateTo)}</i>
          </span>
          <span class="rail-card">
            <span class="rail-main">
              <span class="rail-title">${escapeHtml(item.specializationName)}${item.doctorName ? ` · ${escapeHtml(item.doctorName)}` : ""}</span>
              <span class="rail-meta">${escapeHtml(labels[item.visitMode] || item.visitMode)} · Buổi: ${escapeHtml(periodMap[item.preferredPeriod] || "Bất kỳ")} · ${escapeHtml(item.status)}</span>
            </span>
            <span class="rail-actions">
              ${
                item.status === "active"
                  ? `<button class="btn btn--danger btn--sm" data-cancel-wait="${escapeHtml(item.id)}">Hủy chờ</button>`
                  : ""
              }
            </span>
          </span>
        </li>`;
    })
    .join("")}</ol>`;
  onClick(container, "[data-cancel-wait]", async (btn) => {
    await api(`/api/waiting-list/${Number(btn.dataset.cancelWait)}`, { method: "DELETE" });
    toast("Đã hủy yêu cầu chờ");
    await loadMyWaitingList();
  });
}

export async function createWaitingListEntry(event) {
  event.preventDefault();
  await api("/api/waiting-list", {
    method: "POST",
    body: JSON.stringify({
      specializationId: Number(el("waitSpec").value),
      doctorId: el("waitDoctor").value ? Number(el("waitDoctor").value) : null,
      visitMode: el("waitMode").value,
      preferredPeriod: el("waitPeriod").value,
      preferredDateFrom: el("waitDateFrom").value,
      preferredDateTo: el("waitDateTo").value,
    }),
  });
  toast("Đã đăng ký vào danh sách chờ");
  await loadMyWaitingList();
}

export async function loadMyOffers() {
  const offers = await api("/api/slot-offers/me");
  const container = el("mySlotOffers");
  if (!container) return;
  renderRail(container, offers, {
    emptyText: "Chưa có đề xuất slot nào.",
    row: (item) => ({
      state: item.status === "pending" ? "is-now" : item.status === "accepted" ? "is-done" : "is-off",
      body: `
        <span class="rail-main">
          <span class="rail-title">${escapeHtml(item.doctorName)} · ${escapeHtml(item.specialization)}</span>
          <span class="rail-meta">Phòng ${escapeHtml(item.room)} · ${escapeHtml(labels[item.visitMode] || item.visitMode)} · ${escapeHtml(item.status)}</span>
        </span>
        <span class="rail-actions">
          ${
            item.status === "pending"
              ? `<button class="btn btn--primary btn--sm" data-accept-offer="${escapeHtml(item.id)}">Chấp nhận</button>
                 <button class="btn btn--quiet btn--sm" data-decline-offer="${escapeHtml(item.id)}">Từ chối</button>`
              : ""
          }
        </span>
      `,
    }),
  });
  onClick(container, "[data-accept-offer]", async (btn) => {
    await api(`/api/slot-offers/${Number(btn.dataset.acceptOffer)}/accept`, { method: "POST", body: "{}" });
    toast("Đã chốt lịch hẹn từ đề xuất!");
    window.dispatchEvent(new CustomEvent("medbook:reload"));
  });
  onClick(container, "[data-decline-offer]", async (btn) => {
    await api(`/api/slot-offers/${Number(btn.dataset.declineOffer)}/decline`, { method: "POST", body: "{}" });
    toast("Đã từ chối đề xuất (vẫn giữ vị trí chờ)");
    await loadMyOffers();
  });
}
