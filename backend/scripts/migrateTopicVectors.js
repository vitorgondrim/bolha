const { assertLocalTestMongoUri, connectLocalTestMongo } = require('./localTestMongo.cjs');
if (require.main === module) assertLocalTestMongoUri(process.env.MONGO_URI);

const mongoose = require('mongoose');
const Bubble = require('../src/models/Bubble');
const { buildSubjectVector } = require('../src/utils/topicMatching');

const BATCH_SIZE = 250;

const migrateTopicVectors = async () => {
  assertLocalTestMongoUri(process.env.MONGO_URI);
  if (!process.env.MONGO_URI) {
    throw new Error('MONGO_URI não está configurada.');
  }

  await connectLocalTestMongo(mongoose, process.env.MONGO_URI);
  let operations = [];
  let migrated = 0;

  try {
    const cursor = Bubble.find({
      $or: [
        { subjectVector: { $exists: false } },
        { subjectVector: { $size: 0 } },
      ],
    })
      .select('_id subject title content')
      .lean()
      .cursor();

    for await (const bubble of cursor) {
      operations.push({
        updateOne: {
          filter: {
            _id: bubble._id,
            $or: [
              { subjectVector: { $exists: false } },
              { subjectVector: { $size: 0 } },
            ],
          },
          update: {
            $set: { subjectVector: buildSubjectVector(bubble) },
          },
        },
      });

      if (operations.length >= BATCH_SIZE) {
        const result = await Bubble.bulkWrite(operations, { ordered: false });
        migrated += result.modifiedCount;
        operations = [];
      }
    }

    if (operations.length) {
      const result = await Bubble.bulkWrite(operations, { ordered: false });
      migrated += result.modifiedCount;
    }

    return migrated;
  } finally {
    await mongoose.disconnect();
  }
};

if (require.main === module) {
  migrateTopicVectors()
    .then((migrated) => process.stdout.write(`Vetores de assunto atualizados: ${migrated}\n`))
    .catch(() => {
      process.stderr.write('Falha ao atualizar os vetores de assunto. Confira a conexão e tente novamente.\n');
      process.exitCode = 1;
    });
}

module.exports = { migrateTopicVectors };
