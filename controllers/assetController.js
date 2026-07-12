const { z } = require('zod');
const prisma = require('../utils/prisma');
const { generateAssetQR } = require('../services/qrService');

// Zod Schemas
const assetCreateSchema = z.object({
  code: z.string().min(1, 'Asset code is required'),
  name: z.string().min(1, 'Asset name is required'),
  category: z.string().min(1, 'Category is required'),
  location: z.string().min(1, 'Location is required'),
  condition: z.string().min(1, 'Condition is required'),
  status: z.enum(['Operational', 'IssueReported', 'UnderInspection', 'UnderMaintenance', 'OutOfService', 'Retired']).optional(),
  assignedTechId: z.string().nullable().optional(),
  lastServiceDate: z.string().datetime().nullable().optional(),
  nextServiceDate: z.string().datetime().nullable().optional(),
});

const assetUpdateSchema = z.object({
  name: z.string().min(1, 'Asset name is required').optional(),
  category: z.string().min(1, 'Category is required').optional(),
  location: z.string().min(1, 'Location is required').optional(),
  condition: z.string().min(1, 'Condition is required').optional(),
  status: z.enum(['Operational', 'IssueReported', 'UnderInspection', 'UnderMaintenance', 'OutOfService', 'Retired']).optional(),
  assignedTechId: z.string().nullable().optional(),
  lastServiceDate: z.string().datetime().nullable().optional(),
  nextServiceDate: z.string().datetime().nullable().optional(),
});

// Create Asset (Admin only)
const createAsset = async (req, res) => {
  try {
    const validatedData = assetCreateSchema.parse(req.body);
    const { code, name, category, location, condition, status, assignedTechId, lastServiceDate, nextServiceDate } = validatedData;

    // Check if code is duplicate
    const existingAsset = await prisma.asset.findUnique({ where: { code } });
    if (existingAsset) {
      return res.status(409).json({ message: 'Asset with this code already exists.' });
    }

    // Generate QR code
    const qrCode = await generateAssetQR(code);

    // Create asset
    const newAsset = await prisma.asset.create({
      data: {
        code,
        name,
        category,
        location,
        condition,
        status: status || 'Operational',
        assignedTechId: assignedTechId || null,
        lastServiceDate: lastServiceDate ? new Date(lastServiceDate) : null,
        nextServiceDate: nextServiceDate ? new Date(nextServiceDate) : null,
      },
    });

    // Get actor info
    const user = await prisma.user.findUnique({ where: { id: req.user.id } });
    const actorName = user ? `${user.name} (${user.email})` : `User ${req.user.id}`;

    // Log History
    await prisma.history.create({
      data: {
        assetId: newAsset.id,
        actor: actorName,
        action: 'Asset registered',
      },
    });

    return res.status(201).json({
      message: 'Asset created successfully',
      asset: newAsset,
      qrCode,
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ message: 'Validation failed', errors: error.errors });
    }
    // Handle Prisma duplicate error
    if (error.code === 'P2002') {
      return res.status(409).json({ message: 'Asset with this code already exists.' });
    }
    console.error(error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};

// Get All Assets
const getAllAssets = async (req, res) => {
  try {
    const { status, category, location } = req.query;

    const where = {};
    if (status) where.status = status;
    if (category) where.category = category;
    if (location) {
      where.location = { contains: location, mode: 'insensitive' };
    }

    const assets = await prisma.asset.findMany({
      where,
      include: {
        assignedTech: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
          },
        },
      },
      orderBy: { code: 'asc' },
    });

    return res.status(200).json(assets);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};

// Get Asset By ID
const getAssetById = async (req, res) => {
  try {
    const { id } = req.params;

    const asset = await prisma.asset.findUnique({
      where: { id },
      include: {
        assignedTech: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
          },
        },
        histories: {
          orderBy: { timestamp: 'desc' },
        },
      },
    });

    if (!asset) {
      return res.status(404).json({ message: 'Asset not found.' });
    }

    // Generate QR Code dynamically
    const qrCode = await generateAssetQR(asset.code);

    return res.status(200).json({
      asset,
      qrCode,
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};

// Update Asset (Admin only)
const updateAsset = async (req, res) => {
  try {
    const { id } = req.params;
    const validatedData = assetUpdateSchema.parse(req.body);

    const asset = await prisma.asset.findUnique({ where: { id } });
    if (!asset) {
      return res.status(404).json({ message: 'Asset not found.' });
    }

    // Must not allow changing code
    if (req.body.code && req.body.code !== asset.code) {
      return res.status(400).json({ message: 'Asset code cannot be modified.' });
    }

    const { name, category, location, condition, status, assignedTechId, lastServiceDate, nextServiceDate } = validatedData;

    const updatedAsset = await prisma.asset.update({
      where: { id },
      data: {
        name: name !== undefined ? name : asset.name,
        category: category !== undefined ? category : asset.category,
        location: location !== undefined ? location : asset.location,
        condition: condition !== undefined ? condition : asset.condition,
        status: status !== undefined ? status : asset.status,
        assignedTechId: assignedTechId !== undefined ? assignedTechId : asset.assignedTechId,
        lastServiceDate: lastServiceDate !== undefined ? (lastServiceDate ? new Date(lastServiceDate) : null) : asset.lastServiceDate,
        nextServiceDate: nextServiceDate !== undefined ? (nextServiceDate ? new Date(nextServiceDate) : null) : asset.nextServiceDate,
      },
    });

    // Get actor info
    const user = await prisma.user.findUnique({ where: { id: req.user.id } });
    const actorName = user ? `${user.name} (${user.email})` : `User ${req.user.id}`;

    // Log History
    await prisma.history.create({
      data: {
        assetId: updatedAsset.id,
        actor: actorName,
        action: 'Asset updated',
      },
    });

    return res.status(200).json({
      message: 'Asset updated successfully',
      asset: updatedAsset,
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ message: 'Validation failed', errors: error.errors });
    }
    console.error(error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};

const getAssetHistory = async (req, res) => {
  try {
    const { id } = req.params;

    const asset = await prisma.asset.findUnique({
      where: { id },
    });

    if (!asset) {
      return res.status(404).json({ message: 'Asset not found.' });
    }

    const history = await prisma.history.findMany({
      where: { assetId: id },
      orderBy: { timestamp: 'desc' },
    });

    return res.status(200).json(history);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};

module.exports = {
  createAsset,
  getAllAssets,
  getAssetById,
  updateAsset,
  getAssetHistory,
};
