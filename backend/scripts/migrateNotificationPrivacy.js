const { assertLocalTestMongoUri, connectLocalTestMongo } = require('./localTestMongo.cjs');
if (require.main === module) assertLocalTestMongoUri(process.env.MONGO_URI);

const mongoose = require('mongoose');
const Bubble = require('../src/models/Bubble');
const Notification = require('../src/models/Notification');

const BATCH_SIZE = 250;

const migrateNotificationPrivacy = async () => {
  assertLocalTestMongoUri(process.env.MONGO_URI);
  if (!process.env.MONGO_URI) {
    throw new Error('MONGO_URI nao esta configurada.');
  }

  await connectLocalTestMongo(mongoose, process.env.MONGO_URI);
  let operations = [];
  let migrated = 0;

  try {
    const notifications = Notification.aggregate([
      {
        $match: {
          bubbleId: { $type: 'objectId' },
          isAnonymousBubble: { $ne: true },
        },
      },
      {
        $lookup: {
          from: Bubble.collection.name,
          localField: 'bubbleId',
          foreignField: '_id',
          as: 'bubble',
        },
      },
      { $match: { 'bubble.isAnonymous': true } },
      { $project: { _id: 1 } },
    ]).cursor({ batchSize: BATCH_SIZE });

    for await (const notification of notifications) {
      operations.push({
        updateOne: {
          filter: { _id: notification._id, isAnonymousBubble: { $ne: true } },
          update: { $set: { isAnonymousBubble: true } },
        },
      });

      if (operations.length >= BATCH_SIZE) {
        const result = await Notification.bulkWrite(operations, { ordered: false });
        migrated += result.modifiedCount;
        operations = [];
      }
    }

    if (operations.length) {
      const result = await Notification.bulkWrite(operations, { ordered: false });
      migrated += result.modifiedCount;
    }

    return migrated;
  } finally {
    await mongoose.disconnect();
  }
};

if (require.main === module) {
  migrateNotificationPrivacy()
    .then((migrated) => process.stdout.write(`Notificacoes anonimas atualizadas: ${migrated}\n`))
    .catch(() => {
      process.stderr.write('Falha ao atualizar a privacidade das notificacoes. Confira a conexao e tente novamente.\n');
      process.exitCode = 1;
    });
}

module.exports = { migrateNotificationPrivacy };
