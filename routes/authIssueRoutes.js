const express = require('express');
const router = express.Router();
const {
  assignIssue,
  updateIssueStatus,
  getAllIssues,
  getIssueById,
} = require('../controllers/issueController');
const { createMaintenance } = require('../controllers/maintenanceController');

const auth = require('../middleware/auth');
const roleCheck = require('../middleware/roleCheck');
const upload = require('../middleware/upload');

router.get('/', auth, getAllIssues);
router.get('/:id', auth, getIssueById);
router.put('/:id/assign', auth, roleCheck(['admin']), assignIssue);
router.put('/:id/status', auth, roleCheck(['admin', 'technician']), updateIssueStatus);
router.post(
  '/:id/maintenance',
  auth,
  roleCheck(['technician']),
  upload.array('files', 5),
  upload.verifyFileSignatures,
  createMaintenance
);

module.exports = router;
