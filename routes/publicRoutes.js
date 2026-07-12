const express = require('express');
const router = express.Router();
const rateLimiter = require('../middleware/rateLimiter');
const { getPublicAssetByCode } = require('../controllers/publicController');

// Expose GET /assets/:code with rate limiting (max 20 requests per minute)
router.get('/assets/:code', rateLimiter(20, 60000), getPublicAssetByCode);

module.exports = router;
