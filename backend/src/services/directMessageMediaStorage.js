const mongoose = require('mongoose');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');

const BUCKET_NAME = 'direct_message_media';

const getBucket = () => {
  if (!mongoose.connection.db) throw new Error('Direct message storage is unavailable.');
  return new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: BUCKET_NAME });
};

const storeMessageMedia = async ({ buffer, mimeType }) => {
  const id = new mongoose.Types.ObjectId();
  const upload = getBucket().openUploadStreamWithId(id, `message-${id}`, {
    contentType: mimeType,
    metadata: { purpose: 'direct-message' },
  });
  try {
    await pipeline(Readable.from(buffer), upload);
  } catch (error) {
    try { await getBucket().delete(id); } catch { /* handle partially written GridFS files below */ }
    try { await mongoose.connection.db.collection(BUCKET_NAME + '.chunks').deleteMany({ files_id: id }); } catch { /* preserve the upload error */ }
    try { await mongoose.connection.db.collection(BUCKET_NAME + '.files').deleteOne({ _id: id }); } catch { /* preserve the upload error */ }
    throw error;
  }
  return id;
};

const deleteMessageMedia = async (id) => {
  if (!id) return;
  try {
    await getBucket().delete(id);
  } catch (error) {
    if (error?.codeName === 'FileNotFound' || error?.code === 'ENOENT') return;
    throw error;
  }
};

const openMessageMedia = (id) => getBucket().openDownloadStream(id);

module.exports = { storeMessageMedia, deleteMessageMedia, openMessageMedia };
