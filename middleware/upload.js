const multer = require('multer');

const storage = multer.memoryStorage();

const fileFilter = (req, file, cb) => {
  if (file.mimetype.startsWith('image/') || file.mimetype.startsWith('video/')) {
    cb(null, true);
  } else {
    cb(new Error('Only image and video files are allowed.'), false);
  }
};

const upload = multer({
  storage,
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB
    files: 5,
  },
  fileFilter,
});

// Magic-byte signatures we accept. MIME strings from the client are untrusted;
// this checks the actual file header.
const MAGIC = [
  { mime: 'image/jpeg', bytes: [0xff, 0xd8, 0xff] },
  { mime: 'image/png',  bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { mime: 'image/gif',  bytes: [0x47, 0x49, 0x46, 0x38] },
  { mime: 'image/webp', bytes: [0x52, 0x49, 0x46, 0x46], offset: 0, tail: [0x57, 0x45, 0x42, 0x50], tailOffset: 8 },
  { mime: 'video/mp4',  bytes: [0x66, 0x74, 0x79, 0x70], offset: 4 },
  { mime: 'video/webm', bytes: [0x1a, 0x45, 0xdf, 0xa3] },
  { mime: 'video/quicktime', bytes: [0x66, 0x74, 0x79, 0x70], offset: 4 },
];

const matches = (buf, sig) => {
  const off = sig.offset || 0;
  if (buf.length < off + sig.bytes.length) return false;
  for (let i = 0; i < sig.bytes.length; i++) {
    if (buf[off + i] !== sig.bytes[i]) return false;
  }
  if (sig.tail) {
    for (let i = 0; i < sig.tail.length; i++) {
      if (buf[sig.tailOffset + i] !== sig.tail[i]) return false;
    }
  }
  return true;
};

const verifyFileSignatures = (req, res, next) => {
  const files = req.files || (req.file ? [req.file] : []);
  for (const f of files) {
    if (!f.buffer || !MAGIC.some((sig) => matches(f.buffer, sig))) {
      return res.status(400).json({
        message: `File "${f.originalname}" is not a supported image or video (signature check failed).`,
      });
    }
  }
  next();
};

upload.verifyFileSignatures = verifyFileSignatures;
module.exports = upload;
