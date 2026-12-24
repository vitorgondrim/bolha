// Scripts de manutenção só podem conectar a um banco de teste local explícito.
function assertLocalTestMongoUri(uri) {
  const match = typeof uri === 'string' &&
    /^mongodb:\/\/(127\.0\.0\.1|\[::1\]):(\d{1,5})\/([a-zA-Z0-9_-]+_test)$/.exec(uri);
  if (!match || Number(match[2]) < 1 || Number(match[2]) > 65535) {
    throw new Error('Defina MONGO_URI com loopback, porta explícita e banco terminado em _test.');
  }
  return uri;
}

function connectLocalTestMongo(mongoose, uri) {
  return mongoose.connect(assertLocalTestMongoUri(uri), {
    directConnection: true,
    serverSelectionTimeoutMS: 5000,
  });
}

module.exports = { assertLocalTestMongoUri, connectLocalTestMongo };
