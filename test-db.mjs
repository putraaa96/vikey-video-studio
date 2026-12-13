import { PrismaClient } from '@prisma/client';

const p = new PrismaClient();
try {
  const result = await p.$queryRaw`SELECT COUNT(*) as count FROM video_jobs`;
  console.log('OK - video_jobs count:', result[0].count);
  await p.$disconnect();
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
