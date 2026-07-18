const express = require('express');
const router = express.Router();
const { register, login } = require('../controllers/authController');
const optionalAuth = require('../middleware/optionalAuth');

router.post('/register', optionalAuth, register);
router.post('/login', login);

module.exports = router;
