const { z } = require('zod');
const prisma = require('../utils/prisma');
const { triageIssue } = require('../services/aiService');

const triageInputSchema = z.object({
  assetCode: z.string().min(1, 'Asset code is required'),
  complaint: z.string().min(1, 'Complaint description is required').max(1000, 'Complaint description is too long (max 1000 characters)'),
});

const triageIssueHandler = async (req, res, next) => {
  try {
    // Validate request body
    const validation = triageInputSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        message: 'Invalid request payload.',
        errors: validation.error.errors,
      });
    }

    const { assetCode, complaint } = validation.data;

    // Fetch asset with recent history
    const asset = await prisma.asset.findUnique({
      where: { code: assetCode },
      include: {
        histories: {
          orderBy: { timestamp: 'desc' },
          take: 5,
        },
      },
    });

    if (!asset) {
      return res.status(404).json({
        message: 'Asset not found.',
      });
    }

    // Call AI Triage service
    try {
      const triageResult = await triageIssue(complaint, asset);
      return res.status(200).json(triageResult);
    } catch (aiError) {
      console.error('[AI Triage Error]:', aiError.message, 'Code:', aiError.code);
      // Graceful degradation on AI failures
      return res.status(200).json({
        fallback: true,
        message: 'AI suggestion unavailable — please fill in the details manually.',
      });
    }
  } catch (err) {
    next(err);
  }
};

module.exports = {
  triageIssueHandler,
};
