const mongoose = require('mongoose');
const { randomUUID } = require('crypto');
const Bubble = require('../models/Bubble');
const Notification = require('../models/Notification');
const SystemLock = require('../models/System');
const logger = require('../utils/logger');
const { formatNotificationsForSocket } = require('../utils/notificationPrivacy');
const { checkAndProcessExpiredBubbles } = require('../services/bubbleService');
const {
  checkTenMinuteWarning,
  checkExpiredBubbles,
  sendDailyReminder,
} = require('./checkExpiringBubbles');

const LOCK_ID = 'vitality-watcher';
const LOCK_TTL_MS = 5 * 60 * 1000;
const DAILY_REMINDER_CHECK_INTERVAL_MS = 60 * 60 * 1000;
const instanceId = `pid-${process.pid}-${randomUUID()}`;
let lastDailyReminderCheckAt = 0;
let lastRetentionCheckAt = 0;

/** Acquire the shared job lease. Fail closed when coordination is unavailable. */
const acquireLock = async () => {
  if (mongoose.connection.readyState !== 1) {
    logger.warn('[VitalityLock] MongoDB não conectado; ciclo ignorado.');
    return null;
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + LOCK_TTL_MS);

  try {
    const existing = await SystemLock.findOneAndUpdate(
      {
        _id: LOCK_ID,
        $or: [{ expiresAt: { $lte: now } }, { ownerInstanceId: instanceId }],
      },
      { $set: { ownerInstanceId: instanceId, acquiredAt: now, expiresAt } },
      { returnDocument: 'after' }
    );

    if (existing) return existing;

    // The unique _id lets only one instance win simultaneous first acquisition.
    try {
      return await SystemLock.create({
        _id: LOCK_ID,
        ownerInstanceId: instanceId,
        acquiredAt: now,
        expiresAt,
      });
    } catch (error) {
      if (error.code === 11000) return null;
      throw error;
    }
  } catch (error) {
    logger.warn('[VitalityLock] Falha ao adquirir lock; ciclo ignorado.', {
      error: error.message,
    });
    return null;
  }
};

const releaseLock = async () => {
  try {
    await SystemLock.deleteOne({ _id: LOCK_ID, ownerInstanceId: instanceId });
  } catch (error) {
    logger.warn('[VitalityLock] Não foi possível liberar o lock.', {
      error: error.message,
    });
  }
};

const checkCriticalOxygenWarning = async (io) => {
  const criticalBubbles = await Bubble.aggregate([
    { $match: { oxygenLevel: { $gt: 0 }, diedAt: null, expiresAt: { $gt: new Date() } } },
    {
      $addFields: {
        oxygenPercentage: {
          $multiply: [
            { $divide: ['$oxygenLevel', { $ifNull: ['$maxOxygen', 100] }] },
            100,
          ],
        },
      },
    },
    { $match: { oxygenPercentage: { $lte: 15 } } },
    { $project: { author: 1, isAnonymous: 1, oxygenPercentage: 1 } },
  ]);
  if (!criticalBubbles.length) return;

  const bubbleIds = criticalBubbles.map((bubble) => bubble._id);
  const recentWarnings = await Notification.find({
    bubbleId: { $in: bubbleIds },
    type: 'critical_oxygen_warning',
    createdAt: { $gte: new Date(Date.now() - 60 * 60 * 1000) },
  }).select('bubbleId').lean();
  const alreadyWarned = new Set(recentWarnings.map((item) => String(item.bubbleId)));
  const notifications = criticalBubbles
    .filter((bubble) => !alreadyWarned.has(String(bubble._id)))
    .map((bubble) => ({
      recipient: bubble.author,
      type: 'critical_oxygen_warning',
      bubbleId: bubble._id,
      isAnonymousBubble: bubble.isAnonymous === true,
      content: `Sua bolha está com ${Math.round(bubble.oxygenPercentage)}% de oxigênio. Converse para mantê-la viva.`,
    }));
  if (!notifications.length) return;

  const created = await Notification.insertMany(notifications, { ordered: false });
  const payloads = io ? await formatNotificationsForSocket(created) : [];
  for (const [index, notification] of created.entries()) {
    if (io) io.to(`user_${notification.recipient}`).emit('new_notification', payloads[index]);
  }
};

const startVitalityWatcher = (io) => {
  logger.info('[Background Worker] Monitor de vitalidade ativo.');
  let isRunning = false;

  const runCycle = async () => {
    if (isRunning) return;
    isRunning = true;
    let lock;
    let heartbeat;

    try {
      lock = await acquireLock();
      if (!lock) return;

      heartbeat = setInterval(async () => {
        try {
          const result = await SystemLock.updateOne(
            { _id: LOCK_ID, ownerInstanceId: instanceId },
            { $set: { expiresAt: new Date(Date.now() + LOCK_TTL_MS) } }
          );
          if (result.matchedCount !== 1) {
            logger.error('[VitalityLock] Lease perdido durante o ciclo.');
          }
        } catch (error) {
          logger.error('[VitalityLock] Falha ao renovar lease.', {
            error: error.message,
          });
        }
      }, 30 * 1000);

      await checkAndProcessExpiredBubbles(io);
      await checkTenMinuteWarning(io);
      await checkExpiredBubbles(io);
      await checkCriticalOxygenWarning(io);
      // A exclusão física permanece desabilitada em produção até aprovação específica.
      if (['development', 'test'].includes(process.env.NODE_ENV) &&
        process.env.BUBBLE_RETENTION_CLEANUP_ENABLED === 'true' &&
        Date.now() - lastRetentionCheckAt >= 15 * 60 * 1000) {
        await require('./expireBubbleContent').expireBubbleContent();
        lastRetentionCheckAt = Date.now();
      }
      if (Date.now() - lastDailyReminderCheckAt >= DAILY_REMINDER_CHECK_INTERVAL_MS) {
        lastDailyReminderCheckAt = Date.now();
        await sendDailyReminder(io);
      }
    } catch (error) {
      logger.error('Erro no ciclo de vitalidade.', { error: error.message });
    } finally {
      if (heartbeat) clearInterval(heartbeat);
      if (lock) await releaseLock();
      isRunning = false;
    }
  };

  const interval = setInterval(runCycle, 60 * 1000);
  if (['development', 'test'].includes(process.env.NODE_ENV) && process.env.BUBBLE_RETENTION_CLEANUP_ENABLED === 'true') {
    void runCycle();
  }
  return { interval };
};

module.exports = { startVitalityWatcher, checkCriticalOxygenWarning };
