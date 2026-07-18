const express = require('express');
const router = express.Router();
const { listTechnicians } = require('../controllers/userController');
const auth = require('../middleware/auth');
const roleCheck = require('../middleware/roleCheck');

router.get('/technicians', auth, roleCheck(['admin']), listTechnicians);

module.exports = router;
