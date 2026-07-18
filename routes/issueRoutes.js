const express = require('express');
const router = express.Router();
const { createIssue } = require('../controllers/issueController');
const rateLimiter = require('../middleware/rateLimiter');

router.post('/', rateLimiter(10, 60000), createIssue);

module.exports = router;
