const prisma = require('../utils/prisma');

const getDashboardSummary = async (req, res, next) => {
  try {
    const isTech = req.user.role === 'technician';
    const userId = req.user.id;

    // 1. openIssues: count not in [Resolved, Closed]
    const openIssues = await prisma.issue.count({
      where: {
        status: { notIn: ['Resolved', 'Closed'] },
        ...(isTech && { assignedTechId: userId }),
      },
    });

    // 2. criticalIssues: count priority = Critical, status not in [Resolved, Closed]
    const criticalIssues = await prisma.issue.count({
      where: {
        priority: 'Critical',
        status: { notIn: ['Resolved', 'Closed'] },
        ...(isTech && { assignedTechId: userId }),
      },
    });

    // 3. assetsUnderMaintenance: status in [UnderMaintenance, UnderInspection]
    const assetsUnderMaintenance = await prisma.asset.count({
      where: {
        status: { in: ['UnderMaintenance', 'UnderInspection'] },
        ...(isTech && {
          issues: {
            some: {
              assignedTechId: userId,
            },
          },
        }),
      },
    });

    // 4. overdueForService: nextServiceDate < now, excluding decommissioned assets
    const overdueForService = await prisma.asset.count({
      where: {
        nextServiceDate: { lt: new Date() },
        status: { notIn: ['Retired', 'OutOfService'] },
        ...(isTech && {
          issues: {
            some: {
              assignedTechId: userId,
            },
          },
        }),
      },
    });

    // 5. recentActivity: latest 10 History logs
    const recentActivity = await prisma.history.findMany({
      where: isTech ? {
        asset: {
          issues: {
            some: {
              assignedTechId: userId,
            },
          },
        },
      } : {},
      take: 10,
      orderBy: { timestamp: 'desc' },
      include: {
        asset: {
          select: {
            name: true,
            code: true,
          },
        },
      },
    });

    return res.status(200).json({
      openIssues,
      criticalIssues,
      assetsUnderMaintenance,
      overdueForService,
      recentActivity,
    });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getDashboardSummary,
};
