const prisma = require('../utils/prisma');

const listTechnicians = async (req, res, next) => {
  try {
    const technicians = await prisma.user.findMany({
      where: { role: 'technician' },
      select: { id: true, name: true, email: true },
      orderBy: { name: 'asc' },
    });
    return res.status(200).json(technicians);
  } catch (err) {
    next(err);
  }
};

module.exports = { listTechnicians };
