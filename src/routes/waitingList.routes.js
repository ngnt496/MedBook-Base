const express = require("express");
const waitingListService = require("../services/waitingListService");
const { demoAuth } = require("../middleware/demoAuth");
const { requireRole } = require("../middleware/requireRole");

const router = express.Router();

// Patient: Waiting list endpoints
router.post("/waiting-list", demoAuth, requireRole("patient"), async (req, res, next) => {
  try {
    const entry = await waitingListService.createEntry({
      patientId: req.user.patientId,
      specializationId: req.body.specializationId,
      doctorId: req.body.doctorId,
      visitMode: req.body.visitMode,
      preferredDateFrom: req.body.preferredDateFrom,
      preferredDateTo: req.body.preferredDateTo,
      preferredPeriod: req.body.preferredPeriod,
      priorityLevel: req.body.priorityLevel,
    });
    res.status(201).json({ data: entry });
  } catch (error) {
    next(error);
  }
});

router.get("/waiting-list/me", demoAuth, requireRole("patient"), async (req, res, next) => {
  try {
    res.json({ data: await waitingListService.listMyEntries(req.user.patientId) });
  } catch (error) {
    next(error);
  }
});

router.delete("/waiting-list/:id", demoAuth, requireRole("patient"), async (req, res, next) => {
  try {
    res.json({
      data: await waitingListService.cancelEntry({
        entryId: req.params.id,
        patientId: req.user.patientId,
      }),
    });
  } catch (error) {
    next(error);
  }
});

// Patient: Slot offers endpoints
router.get("/slot-offers/me", demoAuth, requireRole("patient"), async (req, res, next) => {
  try {
    res.json({ data: await waitingListService.listMyOffers(req.user.patientId) });
  } catch (error) {
    next(error);
  }
});

router.post("/slot-offers/:id/accept", demoAuth, requireRole("patient"), async (req, res, next) => {
  try {
    res.json({
      data: await waitingListService.acceptOffer({
        offerId: req.params.id,
        patientId: req.user.patientId,
      }),
    });
  } catch (error) {
    next(error);
  }
});

router.post("/slot-offers/:id/decline", demoAuth, requireRole("patient"), async (req, res, next) => {
  try {
    res.json({
      data: await waitingListService.declineOffer({
        offerId: req.params.id,
        patientId: req.user.patientId,
      }),
    });
  } catch (error) {
    next(error);
  }
});

// Staff: Waiting list coordination & offers
router.get(
  "/staff/slots/:slotId/candidates",
  demoAuth,
  requireRole("staff"),
  async (req, res, next) => {
    try {
      res.json({ data: await waitingListService.listCandidatesForSlot(req.params.slotId) });
    } catch (error) {
      next(error);
    }
  }
);

router.post(
  "/staff/slots/:slotId/offers",
  demoAuth,
  requireRole("staff"),
  async (req, res, next) => {
    try {
      const result = await waitingListService.sendBatchOffers({
        slotId: req.params.slotId,
        limit: req.body?.limit,
      });
      res.status(201).json({ data: result });
    } catch (error) {
      next(error);
    }
  }
);

router.get(
  "/staff/slot-offers/overview",
  demoAuth,
  requireRole("staff"),
  async (req, res, next) => {
    try {
      res.json({ data: await waitingListService.getOffersOverview() });
    } catch (error) {
      next(error);
    }
  }
);

module.exports = router;
