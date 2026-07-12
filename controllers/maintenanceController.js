const prisma = require('../utils/prisma');
const { uploadEvidence } = require('../services/uploadService');

const createMaintenance = async (req, res, next) => {
  try {
    const { id } = req.params; // Issue ID
    let { findings, actionsTaken, partsUsed, cost, nextServiceDate } = req.body;

    if (!findings || !actionsTaken) {
      return res.status(400).json({ message: 'Findings and actionsTaken are required.' });
    }

    // Process partsUsed
    let partsArray = [];
    if (partsUsed) {
      if (typeof partsUsed === 'string') {
        try {
          const parsed = JSON.parse(partsUsed);
          if (Array.isArray(parsed)) {
            partsArray = parsed;
          } else {
            partsArray = [partsUsed];
          }
        } catch {
          partsArray = partsUsed.split(',').map((p) => p.trim()).filter(Boolean);
        }
      } else if (Array.isArray(partsUsed)) {
        partsArray = partsUsed;
      }
    }

    // Parse and validate cost
    const parsedCost = parseFloat(cost || 0);
    if (isNaN(parsedCost) || parsedCost < 0) {
      return res.status(400).json({ message: 'Cost must be a non-negative number.' });
    }

    // Fetch the issue
    const issue = await prisma.issue.findUnique({
      where: { id },
      include: { asset: true },
    });

    if (!issue) {
      return res.status(404).json({ message: 'Issue not found.' });
    }

    // Auth validation check: technician must be assigned to this issue
    if (issue.assignedTechId !== req.user.id) {
      return res.status(403).json({ message: 'Access denied. You are not assigned to this issue.' });
    }

    const completedAt = new Date();

    // Validate nextServiceDate if provided
    let nextServiceDateTime = null;
    if (nextServiceDate) {
      nextServiceDateTime = new Date(nextServiceDate);
      if (isNaN(nextServiceDateTime.getTime())) {
        return res.status(400).json({ message: 'Invalid nextServiceDate format.' });
      }
      if (nextServiceDateTime < completedAt) {
        return res.status(400).json({ message: 'Next service date cannot be before completion date' });
      }
    }

    // Upload files to Cloudinary
    const evidenceUrls = [];
    if (req.files && req.files.length > 0) {
      for (const file of req.files) {
        try {
          const url = await uploadEvidence(file.buffer, file.originalname);
          evidenceUrls.push(url);
        } catch (uploadErr) {
          console.error('[Evidence Upload Failed]:', uploadErr);
          if (process.env.CLOUDINARY_CLOUD_NAME === 'mock-cloud' || process.env.CLOUDINARY_CLOUD_NAME === 'your-cloudinary-cloud-name') {
            evidenceUrls.push(`https://res.cloudinary.com/mock-cloud/image/upload/mock_${file.originalname}`);
          } else {
            return res.status(500).json({ message: 'File upload failed. Please verify Cloudinary keys.' });
          }
        }
      }
    }

    // Execute database transaction
    const maintenance = await prisma.$transaction(async (tx) => {
      // 1. Create Maintenance record
      const record = await tx.maintenance.create({
        data: {
          issueId: issue.id,
          technicianId: req.user.id,
          findings,
          actionsTaken,
          partsUsed: partsArray,
          cost: parsedCost,
          evidenceUrls,
          completedAt,
        },
      });

      // 2. Update Asset's nextServiceDate if provided
      if (nextServiceDateTime) {
        await tx.asset.update({
          where: { id: issue.assetId },
          data: { nextServiceDate: nextServiceDateTime },
        });
      }

      // 3. Create a History entry
      await tx.history.create({
        data: {
          assetId: issue.assetId,
          issueId: issue.id,
          actor: req.user.name || 'Technician',
          action: `Maintenance recorded: ${actionsTaken.substring(0, 100)}`,
        },
      });

      return record;
    });

    return res.status(201).json({
      message: 'Maintenance recorded successfully.',
      maintenance,
    });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  createMaintenance,
};
