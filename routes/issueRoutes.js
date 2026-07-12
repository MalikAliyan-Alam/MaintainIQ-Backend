const express = require('express');
const router = express.Router();
const { createIssue } = require('../controllers/issueController');
const rateLimiter = require('../middleware/rateLimiter');

router.post('/', rateLimiter, createIssue);

module.exports = router;
