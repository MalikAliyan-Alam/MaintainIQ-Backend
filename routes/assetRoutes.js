const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
const roleCheck = require('../middleware/roleCheck');
const { createAsset, getAllAssets, getAssetById, updateAsset, getAssetHistory } = require('../controllers/assetController');

// GET routes - allowed for all authenticated users
router.get('/', auth, getAllAssets);
router.get('/:id', auth, getAssetById);
router.get('/:id/history', auth, getAssetHistory);

// POST & PUT routes - admin only
router.post('/', auth, roleCheck(['admin']), createAsset);
router.put('/:id', auth, roleCheck(['admin']), updateAsset);

module.exports = router;
