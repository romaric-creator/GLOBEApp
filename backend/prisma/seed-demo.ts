/**
 * Seed de démonstration — clients, employés, réservations, commandes
 * Usage : npx tsx prisma/seed-demo.ts
 */
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';

const prisma = new PrismaClient();

async function main() {
  console.log('🌱 Début du seed démo...');

  // ── Employés ──────────────────────────────────────────────────────────────
  const roles = await prisma.role.findMany();
  const adminRole = roles.find((r) => r.nom === 'admin')!;
  const receptionRole = roles.find((r) => r.nom === 'receptionniste') ?? adminRole;

  const pwHash = await bcrypt.hash('demo123', 10);

  const userReception = await prisma.user.upsert({
    where: { email: 'reception@residence.local' },
    update: {},
    create: {
      email: 'reception@residence.local',
      passwordHash: pwHash,
      nom: 'Ondoua',
      prenom: 'Claire',
      roleId: receptionRole.id,
    },
  });

  await prisma.employe.upsert({
    where: { matricule: 'EMP-001' },
    update: {},
    create: {
      matricule: 'EMP-001',
      nom: 'Ondoua',
      prenom: 'Claire',
      poste: 'Réceptionniste',
      salaire: 120000,
      typeContrat: 'CDI',
      userId: userReception.id,
    },
  });

  await prisma.employe.upsert({
    where: { matricule: 'EMP-002' },
    update: {},
    create: {
      matricule: 'EMP-002',
      nom: 'Mbarga',
      prenom: 'Paul',
      poste: 'Serveur',
      salaire: 90000,
      typeContrat: 'CDI',
    },
  });

  await prisma.employe.upsert({
    where: { matricule: 'EMP-003' },
    update: {},
    create: {
      matricule: 'EMP-003',
      nom: 'Ngo Biyong',
      prenom: 'Marie',
      poste: 'Femme de chambre',
      salaire: 80000,
      typeContrat: 'CDD',
    },
  });

  console.log('  ✓ 3 employés créés');

  // ── Clients ───────────────────────────────────────────────────────────────
  const clients = [
    {
      nom: 'Nguema',
      prenom: 'Jean-Baptiste',
      telephone: '677001122',
      email: 'jb.nguema@email.cm',
      typeDocument: 'CNI' as const,
      numeroDocument: 'CNI-CM-12345678',
      nationalite: 'Camerounaise',
      paysProvenance: 'Cameroun',
    },
    {
      nom: 'Ateba',
      prenom: 'Sophie',
      telephone: '699334455',
      email: 'sophie.ateba@gmail.com',
      typeDocument: 'PASSEPORT' as const,
      numeroDocument: 'PAS-CM-98765',
      nationalite: 'Camerounaise',
      paysProvenance: 'France',
    },
    {
      nom: 'Dupont',
      prenom: 'Pierre',
      telephone: '+33612345678',
      email: 'pierre.dupont@outlook.fr',
      typeDocument: 'PASSEPORT' as const,
      numeroDocument: 'PAS-FR-56789012',
      nationalite: 'Française',
      paysProvenance: 'France',
    },
    {
      nom: 'Essomba',
      prenom: 'Raoul',
      telephone: '655778899',
      email: 'r.essomba@business.cm',
      typeDocument: 'CNI' as const,
      numeroDocument: 'CNI-CM-87654321',
      nationalite: 'Camerounaise',
      paysProvenance: 'Cameroun',
    },
    {
      nom: 'Mba Zue',
      prenom: 'Georgette',
      telephone: '691223344',
      email: null,
      typeDocument: 'CNI' as const,
      numeroDocument: 'CNI-CM-11223344',
      nationalite: 'Gabonaise',
      paysProvenance: 'Gabon',
    },
  ];

  const createdClients: { id: string }[] = [];
  for (const c of clients) {
    const existing = await prisma.client.findFirst({
      where: { telephone: c.telephone },
    });
    if (existing) {
      createdClients.push(existing);
    } else {
      const created = await prisma.client.create({ data: c as never });
      createdClients.push(created);
    }
  }
  console.log(`  ✓ ${createdClients.length} clients créés`);

  // ── Réservations ──────────────────────────────────────────────────────────
  const chambres = await prisma.chambre.findMany({ where: { statut: 'DISPONIBLE' } });
  if (chambres.length < 4) {
    console.log('  ⚠ Pas assez de chambres disponibles, réservations ignorées');
  } else {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const addDays = (d: Date, n: number) => {
      const r = new Date(d);
      r.setDate(r.getDate() + n);
      return r;
    };

    // 1. Réservation EN_COURS (check-in déjà fait, client en séjour)
    const resEnCours = await prisma.reservation.findFirst({
      where: { chambreId: chambres[0].id, statut: 'EN_COURS' },
    });
    if (!resEnCours) {
      const r = await prisma.reservation.create({
        data: {
          typeReservation: 'NUIT',
          dateArrivee: addDays(today, -1),
          dateDepart: addDays(today, 2),
          heureArrivee: '14:00',
          heureDepart: '12:00',
          nbPersonnes: 2,
          statut: 'EN_COURS',
          montantTotal: 30000,
          chambreId: chambres[0].id,
          clientId: createdClients[0].id,
          notes: 'Client régulier, chambre non-fumeur',
        },
      });
      await prisma.chambre.update({
        where: { id: chambres[0].id },
        data: { statut: 'OCCUPEE' },
      });
      // Crée la facture séjour associée
      await prisma.factureSejour.upsert({
        where: { numero: 'FS-2026-00001' },
        update: {},
        create: {
          numero: 'FS-2026-00001',
          montantNuitee: 30000,
          montantExtras: 0,
          total: 30000,
          montantPaye: 15000,
          reste: 15000,
          payee: false,
          reservationId: r.id,
        },
      });
    }

    // 2. Réservation CONFIRMEE (arrivée demain)
    const resConfirmee = await prisma.reservation.findFirst({
      where: { chambreId: chambres[1].id, statut: 'CONFIRMEE' },
    });
    if (!resConfirmee) {
      await prisma.reservation.create({
        data: {
          typeReservation: 'NUIT',
          dateArrivee: addDays(today, 1),
          dateDepart: addDays(today, 4),
          heureArrivee: '15:00',
          heureDepart: '12:00',
          nbPersonnes: 1,
          statut: 'CONFIRMEE',
          montantTotal: 30000,
          chambreId: chambres[1].id,
          clientId: createdClients[1].id,
        },
      });
      await prisma.chambre.update({
        where: { id: chambres[1].id },
        data: { statut: 'RESERVEE' },
      });
    }

    // 3. Réservation EN_ATTENTE (demande non encore confirmée)
    const resAttente = await prisma.reservation.findFirst({
      where: { chambreId: chambres[2].id, statut: 'EN_ATTENTE' },
    });
    if (!resAttente) {
      await prisma.reservation.create({
        data: {
          typeReservation: 'NUIT',
          dateArrivee: addDays(today, 3),
          dateDepart: addDays(today, 5),
          nbPersonnes: 2,
          statut: 'EN_ATTENTE',
          montantTotal: 26000,
          chambreId: chambres[2].id,
          clientId: createdClients[2].id,
          notes: 'Client vient de France, arrivée tardive possible',
        },
      });
    }

    // 4. Réservation TERMINEE (séjour passé)
    const resTerminee = await prisma.reservation.findFirst({
      where: { statut: 'TERMINEE' },
    });
    if (!resTerminee) {
      const r = await prisma.reservation.create({
        data: {
          typeReservation: 'NUIT',
          dateArrivee: addDays(today, -5),
          dateDepart: addDays(today, -2),
          heureArrivee: '14:00',
          heureDepart: '12:00',
          nbPersonnes: 2,
          statut: 'TERMINEE',
          montantTotal: 39000,
          chambreId: chambres[3].id,
          clientId: createdClients[3].id,
        },
      });
      await prisma.factureSejour.upsert({
        where: { numero: 'FS-2026-00002' },
        update: {},
        create: {
          numero: 'FS-2026-00002',
          montantNuitee: 39000,
          montantExtras: 0,
          total: 39000,
          montantPaye: 39000,
          reste: 0,
          payee: true,
          reservationId: r.id,
        },
      });
    }

    console.log('  ✓ 4 réservations créées (EN_COURS, CONFIRMEE, EN_ATTENTE, TERMINEE)');
  }

  // ── Commandes restaurant ───────────────────────────────────────────────────
  const adminUser = await prisma.user.findFirst({ where: { email: 'admin@residence.local' } });
  if (adminUser) {
    const produitsResto = await prisma.produit.findMany({
      where: { actif: true, categorie: { parentId: { not: null } } },
      take: 6,
    });

    if (produitsResto.length >= 2) {
      const existing = await prisma.commandeTable.findFirst({
        where: { numero: 'CMD-DEMO-001' },
      });
      if (!existing) {
        await prisma.commandeTable.create({
          data: {
            numero: 'CMD-DEMO-001',
            statut: 'EN_PREPARATION',
            total: Number(produitsResto[0].prixVente) + Number(produitsResto[1].prixVente),
            clientNom: 'Table 3',
            serveurId: adminUser.id,
            lignes: {
              create: [
                {
                  produitId: produitsResto[0].id,
                  quantite: 1,
                  prixUnitaire: produitsResto[0].prixVente,
                },
                {
                  produitId: produitsResto[1].id,
                  quantite: 2,
                  prixUnitaire: produitsResto[1].prixVente,
                },
              ],
            },
          },
        });
        console.log('  ✓ 1 commande restaurant créée');
      }
    }
  }

  console.log('\n✅ Seed démo terminé !');
  console.log('   Compte réception : reception@residence.local / demo123');
}

main()
  .catch((e) => {
    console.error('❌ Erreur seed démo:', e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
