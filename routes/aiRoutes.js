const express = require('express');
const router = express.Router();
const { triageIssueHandler } = require('../controllers/aiController');
const rateLimiter = require('../middleware/rateLimiter');

router.post('/triage', rateLimiter, triageIssueHandler);

module.exports = router;
