const { z } = require('zod');
const prisma = require('../utils/prisma');
const { ISSUE_TRANSITIONS, ASSET_TRANSITIONS, canTransition } = require('../utils/transitions');

const createIssueSchema = z.object({
  assetCode: z.string().min(1, 'Asset code is required'),
  title: z.string().min(1, 'Title is required').max(100, 'Title is too long'),
  description: z.string().min(1, 'Description is required').max(2000, 'Description is too long'),
  category: z.string().min(1, 'Category is required'),
  priority: z.enum(['Low', 'Medium', 'High', 'Critical']),
  reporterName: z.string().min(1, 'Reporter name is required').max(100, 'Reporter name is too long'),
  aiSuggested: z.boolean().optional().default(false),
  aiEditedFields: z.array(z.string()).optional().default([]),
});

const createIssue = async (req, res, next) => {
  try {
    const validation = createIssueSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        message: 'Invalid request payload.',
        errors: validation.error.errors,
      });
    }

    const {
      assetCode,
      title,
      description,
      category,
      priority,
      reporterName,
      aiSuggested,
      aiEditedFields,
    } = validation.data;

    // Look up the asset
    const asset = await prisma.asset.findUnique({
      where: { code: assetCode },
    });

    if (!asset) {
      return res.status(404).json({
        message: 'Asset not found.',
      });
    }

    // Wrap everything in a single transaction, retry on issue-number collision
    const runCreate = () => prisma.$transaction(async (tx) => {
      // Find the highest existing issue number to increment
      const lastIssue = await tx.issue.findFirst({
        orderBy: { issueNumber: 'desc' },
      });

      let nextNum = 1;
      if (lastIssue && lastIssue.issueNumber) {
        const match = lastIssue.issueNumber.match(/ISS-(\d+)/);
        if (match) {
          nextNum = parseInt(match[1], 10) + 1;
        }
      }
      const issueNumber = `ISS-${String(nextNum).padStart(4, '0')}`;

      // 1. Create the Issue record
      const issue = await tx.issue.create({
        data: {
          issueNumber,
          assetId: asset.id,
          reporterName,
          title,
          description,
          category,
          priority,
          status: 'Reported',
          aiSuggested,
          aiEditedFields,
        },
      });

      // 2. Update Asset's status to IssueReported
      await tx.asset.update({
        where: { id: asset.id },
        data: { status: 'IssueReported' },
      });

      // 3. Create a History entry linked to both
      await tx.history.create({
        data: {
          assetId: asset.id,
          issueId: issue.id,
          actor: reporterName,
          action: `Issue reported: ${title}`,
        },
      });

      return issue;
    });

    let result;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        result = await runCreate();
        break;
      } catch (err) {
        if (err.code === 'P2002' && attempt < 2) continue;
        throw err;
      }
    }

    return res.status(201).json({
      message: 'Issue created successfully.',
      issue: result,
    });
  } catch (err) {
    next(err);
  }
};

const assignIssueSchema = z.object({
  technicianId: z.string().uuid('technicianId must be a valid UUID'),
});

const assignIssue = async (req, res, next) => {
  try {
    const { id } = req.params;
    const parsed = assignIssueSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        message: 'Invalid request payload.',
        errors: parsed.error.errors,
      });
    }
    const { technicianId } = parsed.data;

    const issue = await prisma.issue.findUnique({
      where: { id },
      include: { asset: true },
    });

    if (!issue) {
      return res.status(404).json({ message: 'Issue not found.' });
    }

    const technician = await prisma.user.findUnique({
      where: { id: technicianId },
    });

    if (!technician || technician.role !== 'technician') {
      return res.status(400).json({ message: 'Invalid technician ID.' });
    }

    // Validate issue transition
    if (!canTransition(issue.status, 'Assigned', ISSUE_TRANSITIONS)) {
      return res.status(400).json({
        message: `Cannot transition issue status from ${issue.status} to Assigned.`,
        validNextStates: ISSUE_TRANSITIONS[issue.status] || [],
      });
    }

    const updatedIssue = await prisma.$transaction(async (tx) => {
      // Update issue
      const updated = await tx.issue.update({
        where: { id },
        data: {
          assignedTechId: technicianId,
          status: 'Assigned',
        },
      });

      // Update History
      await tx.history.create({
        data: {
          assetId: issue.assetId,
          issueId: issue.id,
          actor: req.user.name || 'System Admin',
          action: `Issue assigned to ${technician.name}`,
        },
      });

      return updated;
    });

    return res.status(200).json({
      message: 'Issue assigned successfully.',
      issue: updatedIssue,
    });
  } catch (err) {
    next(err);
  }
};

const updateIssueStatus = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { status: newStatus } = req.body;

    if (!newStatus) {
      return res.status(400).json({ message: 'Status is required.' });
    }

    const issue = await prisma.issue.findUnique({
      where: { id },
      include: { asset: true },
    });

    if (!issue) {
      return res.status(404).json({ message: 'Issue not found.' });
    }

    // Technician authorization guard
    if (issue.assignedTechId !== req.user.id) {
      return res.status(403).json({ message: 'Access denied. You are not assigned to this issue.' });
    }

    // Validate state transition
    if (!canTransition(issue.status, newStatus, ISSUE_TRANSITIONS)) {
      return res.status(400).json({
        message: `Invalid transition from ${issue.status} to ${newStatus}.`,
        validNextStates: ISSUE_TRANSITIONS[issue.status] || [],
      });
    }

    // Maintenance records resolve check
    if (newStatus === 'Resolved') {
      const maintenanceCount = await prisma.maintenance.count({
        where: { issueId: id },
      });
      if (maintenanceCount === 0) {
        return res.status(400).json({
          message: 'Cannot resolve an issue without at least one maintenance record',
        });
      }
    }

    // Map Asset Status
    let nextAssetStatus = null;
    if (newStatus === 'InspectionStarted') nextAssetStatus = 'UnderInspection';
    else if (newStatus === 'MaintenanceInProgress') nextAssetStatus = 'UnderMaintenance';
    else if (newStatus === 'Resolved') nextAssetStatus = 'Operational';

    const result = await prisma.$transaction(async (tx) => {
      // 1. Update issue status
      const updated = await tx.issue.update({
        where: { id },
        data: { status: newStatus },
      });

      // 2. Transition Asset status if applicable and valid
      if (nextAssetStatus && canTransition(issue.asset.status, nextAssetStatus, ASSET_TRANSITIONS)) {
        await tx.asset.update({
          where: { id: issue.assetId },
          data: { status: nextAssetStatus },
        });
      }

      // 3. Create history trail
      await tx.history.create({
        data: {
          assetId: issue.assetId,
          issueId: issue.id,
          actor: req.user.name || 'Technician',
          action: `Issue status updated from ${issue.status} to ${newStatus}`,
        },
      });

      return updated;
    });

    return res.status(200).json({
      message: 'Issue status updated successfully.',
      issue: result,
    });
  } catch (err) {
    next(err);
  }
};

const getAllIssues = async (req, res, next) => {
  try {
    const { status, priority } = req.query;

    const filter = {};
    if (status) filter.status = status;
    if (priority) filter.priority = priority;

    // Technician role query filtration
    if (req.user.role === 'technician') {
      filter.assignedTechId = req.user.id;
    }

    const issues = await prisma.issue.findMany({
      where: filter,
      include: {
        asset: {
          select: { code: true, name: true, location: true },
        },
        assignedTech: {
          select: { name: true, email: true },
        },
      },
      orderBy: { issueNumber: 'desc' },
    });

    return res.status(200).json(issues);
  } catch (err) {
    next(err);
  }
};

const getIssueById = async (req, res, next) => {
  try {
    const { id } = req.params;

    const issue = await prisma.issue.findUnique({
      where: { id },
      include: {
        asset: true,
        assignedTech: {
          select: { name: true, email: true },
        },
        histories: {
          orderBy: { timestamp: 'desc' },
        },
        maintenances: true,
      },
    });

    if (!issue) {
      return res.status(404).json({ message: 'Issue not found.' });
    }

    // Role verification check
    if (req.user.role === 'technician' && issue.assignedTechId !== req.user.id) {
      return res.status(403).json({ message: 'Access denied. You are not assigned to this issue.' });
    }

    return res.status(200).json(issue);
  } catch (err) {
    next(err);
  }
};

module.exports = {
  createIssue,
  assignIssue,
  updateIssueStatus,
  getAllIssues,
  getIssueById,
};
