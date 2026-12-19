import { PrismaClient, ProjectRole, WorldType } from '@prisma/client';
import * as argon2 from 'argon2';

const prisma = new PrismaClient();

const DEFAULT_CALENDAR = {
  yearZeroLabel: 'Ano da Convergência',
  beforeZeroSuffix: 'A.C.',
  afterZeroSuffix: 'D.C.',
  months: [
    { name: 'Alvorada', days: 30 },
    { name: 'Geada', days: 30 },
    { name: 'Despertar', days: 30 },
    { name: 'Floração', days: 30 },
    { name: 'Solstício', days: 30 },
    { name: 'Brasa', days: 30 },
    { name: 'Colheita', days: 30 },
    { name: 'Crepúsculo', days: 30 },
    { name: 'Névoa', days: 30 },
    { name: 'Cinzas', days: 30 },
    { name: 'Sombra', days: 30 },
    { name: 'Véspera', days: 35 },
  ],
};

async function main(): Promise<void> {
  const adminEmail = 'mestre@5mundos.local';
  const passwordHash = await argon2.hash('Mestre@123456', {
    type: argon2.argon2id,
  });

  const user = await prisma.user.upsert({
    where: { email: adminEmail },
    update: {},
    create: {
      email: adminEmail,
      name: 'Arqui-Cronista (Demo)',
      passwordHash,
      cursorColor: '#D97706',
      emailVerifiedAt: new Date(),
    },
  });

  const projectSlug = 'cronicas-dos-cinco-mundos';
  const existingProject = await prisma.project.findUnique({
    where: { slug: projectSlug },
  });

  if (!existingProject) {
    const project = await prisma.project.create({
      data: {
        name: 'Crônicas dos Cinco Mundos',
        slug: projectSlug,
        description:
          'Universo de fantasia medieval com 4.000 anos de história distribuídos em 5 planetas e 1 plano cósmico.',
        createdById: user.id,
        members: {
          create: {
            userId: user.id,
            role: ProjectRole.OWNER,
          },
        },
        worlds: {
          create: [
            {
              type: WorldType.UNIVERSE,
              orderIndex: 0,
              name: 'O Cosmos',
              slug: 'universo',
              description: 'História cósmica, cosmogonia, deuses antigos e eras universais.',
              calendarConfig: DEFAULT_CALENDAR,
            },
            {
              type: WorldType.PLANET,
              orderIndex: 1,
              name: 'Aethelgard',
              slug: 'planeta-1',
              description: 'Planeta 1 — Reinos humanos, casas nobres e dragões ancestrais.',
              calendarConfig: DEFAULT_CALENDAR,
            },
            {
              type: WorldType.PLANET,
              orderIndex: 2,
              name: 'Khaz-Vorr',
              slug: 'planeta-2',
              description: 'Planeta 2 — Montanhas vulcânicas e cidadelas subterrâneas dos anões.',
              calendarConfig: DEFAULT_CALENDAR,
            },
            {
              type: WorldType.PLANET,
              orderIndex: 3,
              name: 'Sylvaria',
              slug: 'planeta-3',
              description: 'Planeta 3 — Florestas milenares e cortes élficas.',
              calendarConfig: DEFAULT_CALENDAR,
            },
            {
              type: WorldType.PLANET,
              orderIndex: 4,
              name: 'Thalassor',
              slug: 'planeta-4',
              description: 'Planeta 4 — Arquipélagos mercantes e abismos antigos.',
              calendarConfig: DEFAULT_CALENDAR,
            },
            {
              type: WorldType.PLANET,
              orderIndex: 5,
              name: 'Umbrael',
              slug: 'planeta-5',
              description: 'Planeta 5 — Terras crepusculares e ruínas esquecidas.',
              calendarConfig: DEFAULT_CALENDAR,
            },
          ],
        },
      },
      include: { worlds: true },
    });

    console.log(`Projeto demo criado: ${project.name} (${project.worlds.length} mundos).`);
  } else {
    console.log(`Projeto demo já existe: ${existingProject.name}.`);
  }

  console.log(`Seed concluído. Usuário demo: ${adminEmail} / Mestre@123456`);
}

main()
  .catch((err) => {
    console.error('Erro ao executar seed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
