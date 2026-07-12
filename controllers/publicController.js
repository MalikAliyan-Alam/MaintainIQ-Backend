const prisma = require('../utils/prisma');

const getPublicAssetByCode = async (req, res) => {
  try {
    const { code } = req.params;

    // Retrieve asset by code and the last 5 history records
    const asset = await prisma.asset.findUnique({
      where: { code },
      include: {
        histories: {
          orderBy: { timestamp: 'desc' },
          take: 5,
        },
      },
    });

    if (!asset) {
      return res.status(404).json({ message: 'Asset not found.' });
    }

    // Filter histories to contain only timestamp and action (no actor)
    const formattedHistories = asset.histories.map(h => ({
      timestamp: h.timestamp,
      action: h.action,
    }));

    // Construct response containing only permitted fields
    const publicAsset = {
      name: asset.name,
      code: asset.code,
      category: asset.category,
      location: asset.location,
      condition: asset.condition,
      status: asset.status,
      lastServiceDate: asset.lastServiceDate,
      nextServiceDate: asset.nextServiceDate,
      histories: formattedHistories,
      isRetired: asset.status === 'Retired',
    };

    return res.status(200).json(publicAsset);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};

module.exports = {
  getPublicAssetByCode,
};
