import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateChambreDto, UpdateChambreDto } from './dto/create-chambre.dto';
import { CreateReservationDto } from './dto/create-reservation.dto';
import { CheckinExpressDto } from './dto/checkin-express.dto';

function combineDateHour(date: Date, heure: string): Date {
  const [h, m] = heure.split(':').map(Number);
  const d = new Date(date);
  d.setHours(h, m, 0, 0);
  return d;
}

@Injectable()
export class HotelService {
  constructor(private prisma: PrismaService) {}

  // ========================
  // Chambres
  // ========================

  async findAllChambres() {
    return this.prisma.chambre.findMany({
      orderBy: { numero: 'asc' },
    });
  }

  async findOneChambre(id: string) {
    const chambre = await this.prisma.chambre.findUnique({
      where: { id },
      include: {
        reservations: {
          where: { statut: { in: ['EN_ATTENTE', 'CONFIRMEE', 'EN_COURS'] } },
          include: {
            client: { select: { nom: true, prenom: true, telephone: true } },
          },
          orderBy: { dateArrivee: 'asc' },
        },
      },
    });
    if (!chambre) throw new NotFoundException('Chambre introuvable');
    return chambre;
  }

  async createChambre(dto: CreateChambreDto, userRole?: string) {
    if (userRole !== 'admin') {
      throw new ForbiddenException("Seul l'administrateur peut créer des chambres");
    }
    const existing = await this.prisma.chambre.findUnique({
      where: { numero: dto.numero },
    });
    if (existing) throw new ConflictException('Numero de chambre deja utilise');

    return this.prisma.chambre.create({
      data: {
        numero: dto.numero,
        type: dto.type,
        prixNuit: dto.prixNuit,
        prixSieste: dto.prixSieste ?? null,
        prixJournee: dto.prixJournee ?? null,
        description: dto.description ?? null,
        capacite: dto.capacite,
        etage: dto.etage ?? null,
      },
    });
  }

  async updateChambre(id: string, dto: UpdateChambreDto, userRole?: string) {
    if (userRole !== 'admin') {
      throw new ForbiddenException("Seul l'administrateur peut modifier les chambres");
    }
    await this.findOneChambre(id);

    return this.prisma.chambre.update({
      where: { id },
      data: dto,
    });
  }

  async deleteChambre(id: string, userRole?: string) {
    if (userRole !== 'admin') {
      throw new ForbiddenException("Seul l'administrateur peut supprimer des chambres");
    }
    const chambre = await this.prisma.chambre.findUnique({
      where: { id },
      include: {
        reservations: { where: { statut: { in: ['EN_COURS', 'CONFIRMEE'] } } },
      },
    });
    if (!chambre) throw new NotFoundException('Chambre introuvable');
    if (chambre.reservations.length > 0) {
      throw new BadRequestException(
        'Impossible de supprimer une chambre avec des reservations actives',
      );
    }
    return this.prisma.chambre.delete({ where: { id } });
  }

  // ========================
  // Reservations
  // ========================

  async findAllReservations(statut?: string) {
    const where: Record<string, unknown> = {};
    if (statut) where.statut = statut;

    return this.prisma.reservation.findMany({
      where,
      orderBy: { dateArrivee: 'desc' },
      include: {
        chambre: { select: { numero: true, type: true } },
        client: { select: { nom: true, prenom: true, telephone: true } },
      },
    });
  }

  async findOneReservation(id: string) {
    const reservation = await this.prisma.reservation.findUnique({
      where: { id },
      include: {
        chambre: true,
        client: true,
      },
    });
    if (!reservation) throw new NotFoundException('Reservation introuvable');
    return reservation;
  }

  async createReservation(dto: CreateReservationDto) {
    const chambre = await this.prisma.chambre.findUnique({
      where: { id: dto.chambreId },
    });
    if (!chambre) throw new NotFoundException('Chambre introuvable');

    if (dto.nbPersonnes > chambre.capacite) {
      throw new BadRequestException(
        `Capacite maximale: ${chambre.capacite} personne(s)`,
      );
    }

    const typeReservation = dto.typeReservation ?? 'NUIT';
    const dateArrivee = new Date(dto.dateArrivee);

    // ── Règles métier par type ────────────────────────────────────────────────

    let heureArrivee: string | null = dto.heureArrivee ?? null;
    let heureDepart: string | null = null;
    let dateDepart: Date;

    if (typeReservation === 'NUIT') {
      // Nuitée : départ fixé à nbNuits jours plus tard à 12h00
      const nbNuits = dto.nbNuits ?? 1;
      dateDepart = new Date(dateArrivee);
      dateDepart.setDate(dateDepart.getDate() + nbNuits);
      heureDepart = '12:00';

    } else if (typeReservation === 'SIESTE_PROLONGEE') {
      // Sieste prolongée : arrivée >= 22h00, durée 8h glissantes
      if (!heureArrivee) {
        throw new BadRequestException('heureArrivee est obligatoire pour une sieste prolongée');
      }
      const [hh] = heureArrivee.split(':').map(Number);
      if (hh < 22) {
        throw new BadRequestException(
          'La sieste prolongée est réservée aux arrivées à partir de 22h00',
        );
      }
      // Calcul départ : arrivée + 8h
      const departTotalMinutes = hh * 60 + (parseInt(heureArrivee.split(':')[1]) || 0) + 8 * 60;
      const departH = Math.floor(departTotalMinutes / 60) % 24;
      const departM = departTotalMinutes % 60;
      heureDepart = `${String(departH).padStart(2, '0')}:${String(departM).padStart(2, '0')}`;
      // Si départ dépasse minuit → lendemain
      if (departTotalMinutes >= 24 * 60) {
        dateDepart = new Date(dateArrivee);
        dateDepart.setDate(dateDepart.getDate() + 1);
      } else {
        dateDepart = new Date(dateArrivee);
      }

    } else {
      // Sieste (journée) : même jour, heureArrivee + heureDepart obligatoires
      if (!dto.heureArrivee || !dto.heureDepart) {
        throw new BadRequestException(
          'heureArrivee et heureDepart sont obligatoires pour une sieste',
        );
      }
      if (dto.heureArrivee >= dto.heureDepart) {
        throw new BadRequestException(
          "L'heure de départ doit être après l'heure d'arrivée",
        );
      }
      heureDepart = dto.heureDepart;
      dateDepart = new Date(dateArrivee);
    }

    // ── Calcul du montant ─────────────────────────────────────────────────────
    let montantTotal: number;
    if (typeReservation === 'SIESTE') {
      if (!chambre.prixSieste) {
        throw new BadRequestException(
          'Cette chambre ne propose pas de tarif sieste',
        );
      }
      montantTotal = Number(chambre.prixSieste);
    } else if (typeReservation === 'SIESTE_PROLONGEE') {
      if (!chambre.prixJournee) {
        throw new BadRequestException(
          'Cette chambre ne propose pas de tarif sieste prolongée',
        );
      }
      montantTotal = Number(chambre.prixJournee);
    } else {
      montantTotal = Number(chambre.prixNuit) * (dto.nbNuits ?? 1);
    }

    return this.prisma.$transaction(async (tx) => {
      // Vérification de conflit avec prise en compte des créneaux horaires
      const reservationsActives = await tx.reservation.findMany({
        where: {
          chambreId: dto.chambreId,
          statut: { in: ['EN_ATTENTE', 'CONFIRMEE', 'EN_COURS'] },
          dateArrivee: { lte: dateDepart },
          dateDepart: { gte: dateArrivee },
        },
      });

      for (const existing of reservationsActives) {
        // Comparaison de datetimes réelles pour éviter les faux conflits
        // (ex: NUIT J→J+1 12h00 + NUIT J+1→J+2 12h00 = back-to-back valide)
        const existStart = combineDateHour(existing.dateArrivee, existing.heureArrivee ?? '00:00');
        const existEnd = combineDateHour(existing.dateDepart, existing.heureDepart ?? '23:59');
        const newStart = combineDateHour(dateArrivee, heureArrivee ?? (typeReservation === 'NUIT' ? '12:00' : '00:00'));
        const newEnd = combineDateHour(dateDepart, heureDepart ?? '23:59');

        if (newEnd <= existStart || newStart >= existEnd) continue;

        throw new ConflictException(
          `La chambre est déjà réservée sur ce créneau (${existing.heureArrivee ?? '?'}-${existing.heureDepart ?? '?'})`,
        );
      }

      const reservation = await tx.reservation.create({
        data: {
          typeReservation,
          dateArrivee,
          dateDepart,
          heureArrivee: heureArrivee ?? null,
          heureDepart: heureDepart ?? null,
          nbPersonnes: dto.nbPersonnes,
          montantTotal,
          notes: dto.notes || null,
          chambreId: dto.chambreId,
          clientId: dto.clientId,
          typeDocumentClient: dto.typeDocumentClient ?? null,
          numeroDocumentClient: dto.numeroDocumentClient ?? null,
          nationaliteClient: dto.nationaliteClient ?? null,
        },
        include: {
          chambre: { select: { numero: true, type: true } },
          client: { select: { nom: true, prenom: true } },
        },
      });

      await tx.chambre.update({
        where: { id: dto.chambreId },
        data: { statut: 'RESERVEE' },
      });

      return reservation;
    });
  }


  async confirmerReservation(id: string) {
    const reservation = await this.findOneReservation(id);
    if (reservation.statut !== 'EN_ATTENTE') {
      throw new BadRequestException(
        'Seule une reservation en attente peut etre confirmee',
      );
    }
    await this.prisma.chambre.update({
      where: { id: reservation.chambreId },
      data: { statut: 'RESERVEE' },
    });

    return this.prisma.reservation.update({
      where: { id },
      data: { statut: 'CONFIRMEE' },
    });
  }

  async annulerReservation(id: string) {
    const reservation = await this.findOneReservation(id);
    if (reservation.statut === 'TERMINEE' || reservation.statut === 'ANNULEE') {
      throw new BadRequestException(
        'Cette reservation ne peut plus etre annulee',
      );
    }

    const hasOtherActiveReservation = await this.prisma.reservation.findFirst({
      where: {
        chambreId: reservation.chambreId,
        id: { not: id },
        statut: { in: ['EN_ATTENTE', 'CONFIRMEE', 'EN_COURS'] },
      },
    });

    if (!hasOtherActiveReservation) {
      await this.prisma.chambre.update({
        where: { id: reservation.chambreId },
        data: { statut: 'DISPONIBLE' },
      });
    }

    return this.prisma.reservation.update({
      where: { id },
      data: { statut: 'ANNULEE' },
    });
  }

  async checkIn(id: string) {
    const reservation = await this.findOneReservation(id);
    if (
      reservation.statut !== 'CONFIRMEE' &&
      reservation.statut !== 'EN_ATTENTE'
    ) {
      throw new BadRequestException(
        'Check-in possible uniquement pour une reservation confirmee ou en attente',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const annee = new Date().getFullYear();
      const last = await tx.factureSejour.findFirst({
        where: { numero: { startsWith: `FS-${annee}-` } },
        orderBy: { numero: 'desc' },
      });
      const seq = last ? parseInt(last.numero.split('-')[2]) + 1 : 1;
      const numero = `FS-${annee}-${String(seq).padStart(5, '0')}`;
      await tx.chambre.update({
        where: { id: reservation.chambreId },
        data: { statut: 'OCCUPEE' },
      });

      const updated = await tx.reservation.update({
        where: { id },
        data: { statut: 'EN_COURS' },
        include: {
          chambre: { select: { numero: true, type: true, prixNuit: true } },
          client: { select: { nom: true, prenom: true } },
        },
      });

      const factureExistante = await tx.factureSejour.findUnique({
        where: { reservationId: id },
      });

      if (!factureExistante) {
        const montantNuitee = Number(reservation.montantTotal);
        await tx.factureSejour.create({
          data: {
            numero,
            montantNuitee,
            montantExtras: 0,
            total: montantNuitee,
            reste: montantNuitee,
            reservationId: id,
          },
        });
      }

      return updated;
    });
  }

  async checkOut(id: string, force = false) {
    const reservation = await this.findOneReservation(id);
    if (reservation.statut !== 'EN_COURS') {
      throw new BadRequestException(
        'Check-out possible uniquement pour une reservation en cours',
      );
    }

    const facture = await this.prisma.factureSejour.findUnique({
      where: { reservationId: id },
    });

    if (!force && facture && Number(facture.reste) > 0) {
      throw new BadRequestException(
        `Solde impaye de ${Number(facture.reste).toLocaleString()} FCFA. Encaissez avant le check-out ou forcez le depart.`,
      );
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.chambre.update({
        where: { id: reservation.chambreId },
        data: { statut: 'DISPONIBLE' },
      });

      if (force && facture && Number(facture.reste) > 0) {
        await tx.factureSejour.update({
          where: { id: facture.id },
          data: { reste: 0, payee: true },
        });
      }

      return tx.reservation.update({
        where: { id },
        data: { statut: 'TERMINEE' },
        include: {
          chambre: { select: { numero: true, type: true } },
          client: { select: { nom: true, prenom: true } },
        },
      });
    });
  }

  // ========================
  // Checkin Express (réservation + paiement + EN_COURS en une transaction)
  // ========================

  async checkinExpress(dto: CheckinExpressDto) {
    const chambre = await this.prisma.chambre.findUnique({ where: { id: dto.chambreId } });
    if (!chambre) throw new NotFoundException('Chambre introuvable');
    if (dto.nbPersonnes > chambre.capacite)
      throw new BadRequestException(`Capacite maximale: ${chambre.capacite} personne(s)`);

    const typeReservation = dto.typeReservation ?? 'NUIT';
    const dateArrivee = new Date(dto.dateArrivee);

    let heureArrivee: string | null = dto.heureArrivee ?? null;
    let heureDepart: string | null = null;
    let dateDepart: Date;

    if (typeReservation === 'NUIT') {
      const nbNuits = dto.nbNuits ?? 1;
      dateDepart = new Date(dateArrivee);
      dateDepart.setDate(dateDepart.getDate() + nbNuits);
      heureDepart = '12:00';
    } else if (typeReservation === 'SIESTE_PROLONGEE') {
      if (!heureArrivee) throw new BadRequestException('heureArrivee obligatoire pour sieste prolongée');
      const [hh] = heureArrivee.split(':').map(Number);
      if (hh < 22) throw new BadRequestException('Sieste prolongée : arrivée à partir de 22h00');
      const totalMin = hh * 60 + (parseInt(heureArrivee.split(':')[1]) || 0) + 8 * 60;
      const dH = Math.floor(totalMin / 60) % 24;
      const dM = totalMin % 60;
      heureDepart = `${String(dH).padStart(2, '0')}:${String(dM).padStart(2, '0')}`;
      dateDepart = new Date(dateArrivee);
      if (totalMin >= 24 * 60) dateDepart.setDate(dateDepart.getDate() + 1);
    } else {
      if (!dto.heureArrivee || !dto.heureDepart)
        throw new BadRequestException('heureArrivee et heureDepart obligatoires pour sieste');
      if (dto.heureArrivee >= dto.heureDepart)
        throw new BadRequestException("L'heure de départ doit être après l'heure d'arrivée");
      heureDepart = dto.heureDepart;
      dateDepart = new Date(dateArrivee);
    }

    let montantTotal: number;
    if (typeReservation === 'SIESTE') {
      if (!chambre.prixSieste) throw new BadRequestException('Pas de tarif sieste pour cette chambre');
      montantTotal = Number(chambre.prixSieste);
    } else if (typeReservation === 'SIESTE_PROLONGEE') {
      if (!chambre.prixJournee) throw new BadRequestException('Pas de tarif sieste prolongée pour cette chambre');
      montantTotal = Number(chambre.prixJournee);
    } else {
      montantTotal = Number(chambre.prixNuit) * (dto.nbNuits ?? 1);
    }

    const montantPaye = dto.montantPaye ?? 0;
    const moyen = dto.moyenPaiement ?? 'ESPECES';

    return this.prisma.$transaction(async (tx) => {
      // Vérification conflit
      const actives = await tx.reservation.findMany({
        where: {
          chambreId: dto.chambreId,
          statut: { in: ['EN_ATTENTE', 'CONFIRMEE', 'EN_COURS'] },
          dateArrivee: { lte: dateDepart },
          dateDepart: { gte: dateArrivee },
        },
      });
      for (const ex of actives) {
        const existStart = combineDateHour(ex.dateArrivee, ex.heureArrivee ?? '00:00');
        const existEnd = combineDateHour(ex.dateDepart, ex.heureDepart ?? '23:59');
        const newStart = combineDateHour(dateArrivee, heureArrivee ?? (typeReservation === 'NUIT' ? '12:00' : '00:00'));
        const newEnd = combineDateHour(dateDepart, heureDepart ?? '23:59');
        if (newEnd <= existStart || newStart >= existEnd) continue;
        throw new ConflictException(`Chambre déjà réservée sur ce créneau`);
      }

      // Arrivée aujourd'hui → check-in immédiat (EN_COURS), sinon → CONFIRMEE
      const todayStr = new Date().toLocaleDateString('en-CA'); // "YYYY-MM-DD" local
      const arriveAujourdhui = dto.dateArrivee <= todayStr;
      const statut = arriveAujourdhui ? 'EN_COURS' : 'CONFIRMEE';
      const statutChambre = arriveAujourdhui ? 'OCCUPEE' : 'RESERVEE';

      const reservation = await tx.reservation.create({
        data: {
          typeReservation,
          dateArrivee,
          dateDepart,
          heureArrivee: heureArrivee ?? null,
          heureDepart: heureDepart ?? null,
          nbPersonnes: dto.nbPersonnes,
          montantTotal,
          notes: dto.notes ?? null,
          chambreId: dto.chambreId,
          clientId: dto.clientId,
          typeDocumentClient: dto.typeDocumentClient ?? null,
          numeroDocumentClient: dto.numeroDocumentClient ?? null,
          nationaliteClient: dto.nationaliteClient ?? null,
          statut,
        },
        include: {
          chambre: { select: { numero: true, type: true } },
          client: { select: { nom: true, prenom: true } },
        },
      });

      await tx.chambre.update({ where: { id: dto.chambreId }, data: { statut: statutChambre } });

      // Facture + paiement uniquement si check-in immédiat
      let facture: Awaited<ReturnType<typeof tx.factureSejour.create>> | null = null;
      if (arriveAujourdhui) {
        const annee = new Date().getFullYear();
        const last = await tx.factureSejour.findFirst({
          where: { numero: { startsWith: `FS-${annee}-` } },
          orderBy: { numero: 'desc' },
        });
        const seq = last ? parseInt(last.numero.split('-')[2]) + 1 : 1;
        const numero = `FS-${annee}-${String(seq).padStart(5, '0')}`;
        const reste = Math.max(0, montantTotal - montantPaye);
        facture = await tx.factureSejour.create({
          data: {
            numero,
            montantNuitee: montantTotal,
            montantExtras: 0,
            total: montantTotal,
            montantPaye,
            reste,
            payee: reste === 0,
            reservationId: reservation.id,
          },
        });
        if (montantPaye > 0) {
          const ref = `EXP-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
          await tx.paiementTranche.create({
            data: {
              montant: montantPaye,
              moyen,
              reference: ref,
              notes: "Paiement à l'enregistrement",
              factureSejourId: facture.id,
            },
          });
        }
      }

      return { reservation, facture, statut };
    });
  }

  // ========================
  // Factures
  // ========================

  async findAllFactures(payee?: boolean) {
    const where: Record<string, unknown> = {};
    if (payee !== undefined) where.payee = payee;
    return this.prisma.factureSejour.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        reservation: {
          include: {
            client: { select: { nom: true, prenom: true, telephone: true } },
            chambre: { select: { numero: true, type: true } },
          },
        },
        paiement: true,
      },
    });
  }

  async findOneFacture(id: string) {
    const facture = await this.prisma.factureSejour.findUnique({
      where: { id },
      include: {
        reservation: {
          include: {
            client: true,
            chambre: true,
          },
        },
        paiement: true,
        tranches: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!facture) throw new NotFoundException('Facture introuvable');
    return facture;
  }

  async findFactureByReservation(reservationId: string) {
    return this.prisma.factureSejour.findUnique({
      where: { reservationId },
      include: {
        paiement: true,
        tranches: { orderBy: { createdAt: 'asc' } },
        reservation: {
          include: {
            client: { select: { nom: true, prenom: true, telephone: true } },
            chambre: { select: { numero: true, type: true } },
          },
        },
      },
    });
  }

  // ========================
  // Stats
  // ========================

  async getStats() {
    const chambres = await this.prisma.chambre.findMany();
    const total = chambres.length;
    const occupees = chambres.filter((c) => c.statut === 'OCCUPEE').length;
    const disponibles = chambres.filter(
      (c) => c.statut === 'DISPONIBLE',
    ).length;
    const maintenance = chambres.filter(
      (c) => c.statut === 'MAINTENANCE',
    ).length;
    const reservees = chambres.filter((c) => c.statut === 'RESERVEE').length;

    const reservationsEnCours = await this.prisma.reservation.count({
      where: { statut: 'EN_COURS' },
    });

    const reservationsAVenir = await this.prisma.reservation.count({
      where: { statut: { in: ['EN_ATTENTE', 'CONFIRMEE'] } },
    });

    return {
      total,
      occupees,
      disponibles,
      maintenance,
      reservees,
      tauxOccupation: total > 0 ? Math.round((occupees / total) * 100) : 0,
      reservationsEnCours,
      reservationsAVenir,
    };
  }
}
