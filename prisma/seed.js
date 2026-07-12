const prisma = require('../utils/prisma');
const bcrypt = require('bcryptjs');

async function main() {
  // Hash a default password
  const passwordHash = await bcrypt.hash('Password123!', 10);

  // 1. Create one admin user
  const admin = await prisma.user.upsert({
    where: { email: 'admin@maintainiq.com' },
    update: {},
    create: {
      name: 'System Admin',
      email: 'admin@maintainiq.com',
      passwordHash,
      role: 'admin',
    },
  });

  // 2. Create one technician user
  const technician = await prisma.user.upsert({
    where: { email: 'tech@maintainiq.com' },
    update: {},
    create: {
      name: 'John Tech',
      email: 'tech@maintainiq.com',
      passwordHash,
      role: 'technician',
    },
  });

  console.log('Seeded users:', { admin: admin.email, technician: technician.email });

  // 3. Create 5 sample assets
  const assetsData = [
    {
      code: 'AST-PROJ-001',
      name: 'Conference Room Projector',
      category: 'Electronics',
      location: 'Meeting Room A',
      condition: 'Excellent',
      status: 'Operational',
      assignedTechId: technician.id,
    },
    {
      code: 'AST-AC-002',
      name: 'Main Hall AC Unit',
      category: 'HVAC',
      location: 'Ground Floor Lobby',
      condition: 'Good',
      status: 'Operational',
      assignedTechId: technician.id,
    },
    {
      code: 'AST-GEN-003',
      name: 'Emergency Backup Generator',
      category: 'Power Systems',
      location: 'Rear Service Yard',
      condition: 'Fair',
      status: 'UnderInspection',
      assignedTechId: technician.id,
    },
    {
      code: 'AST-PUMP-004',
      name: 'Basement Water Pump',
      category: 'Plumbing',
      location: 'Sub-Basement Utility Room',
      condition: 'Needs Maintenance',
      status: 'IssueReported',
      assignedTechId: technician.id,
    },
    {
      code: 'AST-ELEV-005',
      name: 'West Wing Passenger Elevator',
      category: 'Transportation',
      location: 'West Elevator Shaft',
      condition: 'Good',
      status: 'Operational',
      assignedTechId: technician.id,
    },
  ];

  for (const asset of assetsData) {
    const createdAsset = await prisma.asset.upsert({
      where: { code: asset.code },
      update: {
        name: asset.name,
        category: asset.category,
        location: asset.location,
        condition: asset.condition,
        status: asset.status,
        assignedTechId: asset.assignedTechId,
      },
      create: asset,
    });
    console.log(`Seeded asset: ${createdAsset.name} (${createdAsset.code})`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
