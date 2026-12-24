const { assertLocalTestMongoUri, connectLocalTestMongo } = require('./localTestMongo.cjs');
if (require.main === module) assertLocalTestMongoUri(process.env.MONGO_URI);
// ============================================================
// BOLHA - REDE SOCIAL EFÊMERA
// Arquivo: scripts/migrateBubbleSchema.js
// Propósito: Script de migração para adicionar os 12 novos campos
//            do sistema "Mente Coletiva" em todas as bolhas existentes.
// Uso: node scripts/migrateBubbleSchema.js
// ============================================================


const mongoose = require('mongoose');
const logger = require('../src/utils/logger');
const { buildSubjectVector } = require('../src/utils/topicMatching');

const DEFAULT_MAX_OXYGEN = 100;
const DEFAULT_OXYGEN_DECAY_RATE = 4.1667;

const resolveLegacyVitality = (bubble, now = Date.now()) => {
  const maxOxygen = Math.min(1000, Math.max(1, bubble.maxOxygen ?? DEFAULT_MAX_OXYGEN));
  const oxygenDecayRate = Math.min(50, Math.max(0.5, bubble.oxygenDecayRate ?? DEFAULT_OXYGEN_DECAY_RATE));
  const fallbackExpiry = bubble.createdAt
    ? new Date(bubble.createdAt).getTime() + 24 * 60 * 60 * 1000
    : now + 24 * 60 * 60 * 1000;
  const savedExpiry = bubble.expiresAt ? new Date(bubble.expiresAt).getTime() : fallbackExpiry;
  const expiresAt = Number.isFinite(savedExpiry) ? savedExpiry : fallbackExpiry;
  const remainingHours = Math.max(0, (expiresAt - now) / (60 * 60 * 1000));

  return {
    maxOxygen,
    oxygenDecayRate,
    oxygenLevel: Math.min(maxOxygen, remainingHours * oxygenDecayRate),
  };
};

// Schema inline para evitar dependência do modelo (pode estar desatualizado)
const bubbleMigrationSchema = new mongoose.Schema({}, { strict: false, collection: 'bubbles' });
const BubbleMigration = mongoose.model('BubbleMigration', bubbleMigrationSchema);

const MIGRATION_BATCH_SIZE = 500;

const migrateBubbles = async () => {
  assertLocalTestMongoUri(process.env.MONGO_URI);
  try {
    logger.info('Conectando ao MongoDB...');
    await connectLocalTestMongo(mongoose, process.env.MONGO_URI);
    logger.info('Conexao estabelecida. Iniciando migracao...');

    let totalProcessed = 0;
    let totalUpdated = 0;
    let lastProcessedId = null;

    while (true) {
      const filter = lastProcessedId ? { _id: { $gt: lastProcessedId } } : {};
      const bubbles = await BubbleMigration
        .find(filter)
        .select('_id parentBubble depthLevel commentsCount comments inheritanceChain isOrphan promotedFromChild expiresAt createdAt oxygenLevel maxOxygen oxygenDecayRate lastOxygenDecayCheck oxygenInjections gravityCenter hasLeaked diedAt subjectVector childrenBubbles title subject')
        .sort({ _id: 1 })
        .limit(MIGRATION_BATCH_SIZE)
        .lean();

      if (bubbles.length === 0) {
        break;
      }

      const bulkOps = [];

      for (const bubble of bubbles) {
        const updates = {};
        const vitality = resolveLegacyVitality(bubble);

        // 1. parentBubbleAuthor — preencher se parentBubble existir
        if (bubble.parentBubble && !bubble.parentBubbleAuthor) {
          updates.parentBubbleAuthor = null; // será populado depois, se necessário
        }

        // 2. depthLevel — 0 se for raiz, 1+ se tiver parentBubble
        if (bubble.depthLevel === undefined) {
          if (bubble.parentBubble) {
            // Tenta descobrir a profundidade procurando o pai
            // Como não temos garantia de ordem, assume profundidade 1
            updates.depthLevel = 1;
          } else {
            updates.depthLevel = 0;
          }
        }

        if (bubble.commentsCount === undefined || bubble.commentsCount === null) {
          updates.commentsCount = bubble.comments?.length || 0;
        }

        // 3. inheritanceChain
        if (!bubble.inheritanceChain) {
          updates.inheritanceChain = [];
        }

        // 4. isOrphan
        if (bubble.isOrphan === undefined) {
          updates.isOrphan = false;
        }

        // 5. promotedFromChild
        if (bubble.promotedFromChild === undefined) {
          updates.promotedFromChild = false;
        }

        // 6. oxygenLevel — preserva a validade já gravada no documento
        if (bubble.oxygenLevel === undefined) {
          updates.oxygenLevel = vitality.oxygenLevel;
        }

        // 7. maxOxygen
        if (bubble.maxOxygen === undefined) {
          updates.maxOxygen = vitality.maxOxygen;
        }

        // 8. oxygenDecayRate
        if (bubble.oxygenDecayRate === undefined) {
          updates.oxygenDecayRate = vitality.oxygenDecayRate;
        }

        // 9. lastOxygenDecayCheck
        if (!bubble.lastOxygenDecayCheck) {
          updates.lastOxygenDecayCheck = new Date();
        }

        // 10. oxygenInjections
        if (!bubble.oxygenInjections) {
          updates.oxygenInjections = [];
        }

        // 11. gravityCenter
        if (!bubble.gravityCenter) {
          updates.gravityCenter = { x: 0, y: 0 };
        }

        if (bubble.hasLeaked === undefined) updates.hasLeaked = false;
        if (bubble.diedAt === undefined) {
          updates.diedAt = bubble.expiresAt && new Date(bubble.expiresAt) <= new Date()
            ? new Date(bubble.expiresAt)
            : null;
        }

        // 12. subjectVector
        if (!Array.isArray(bubble.subjectVector) || bubble.subjectVector.length === 0) {
          updates.subjectVector = buildSubjectVector(bubble);
        }

        const unset = bubble.childrenBubbles === undefined ? null : { childrenBubbles: '' };

        // Remove o array legado e aplica apenas atualizações pendentes.
        if (Object.keys(updates).length > 0 || unset) {
          const update = {};
          if (Object.keys(updates).length > 0) update.$set = updates;
          if (unset) update.$unset = unset;

          bulkOps.push({
            updateOne: {
              filter: { _id: bubble._id },
              update
            }
          });
        }
      }

      if (bulkOps.length > 0) {
        const result = await BubbleMigration.bulkWrite(bulkOps, { ordered: false });
        totalUpdated += result.modifiedCount;
        logger.info(`Lote processado: ${bulkOps.length} documentos atualizados.`);
      }

      totalProcessed += bubbles.length;
      lastProcessedId = bubbles[bubbles.length - 1]._id;
      logger.info(`Progresso: ${totalProcessed} bolhas verificadas.`);
    }

    logger.info(`Migracao concluida! Total verificados: ${totalProcessed}, Total atualizados: ${totalUpdated}`);

    await mongoose.disconnect();
    logger.info('Desconectado do MongoDB.');
    process.exit(0);
  } catch (error) {
    logger.error('Falha na migracao:', { error: error.message, stack: error.stack });
    await mongoose.disconnect();
    process.exit(1);
  }
};

if (require.main === module) migrateBubbles();

module.exports = { migrateBubbles, resolveLegacyVitality };
