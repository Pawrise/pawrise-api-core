import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Errors } from '../../domain/errors';
import { isSamplePhoto } from '../../domain/pet-rules';
import { isoSeconds } from '../../domain/location-simulation';
import { Clock } from '../../infra/clock';
import { PhotoStorage } from '../../infra/photo-storage';
import { PrismaService } from '../../infra/prisma.service';
import { UserDirectory, type DirectoryUser } from '../../infra/user-directory';
import type { PetDto } from '../shared/pet.dto';
import { Pets } from '../shared/pets';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Schéma `PetOwner` du contrat. */
export interface PetOwnerDto {
  userId: string | null;
  name: string | null;
  email: string;
  role: 'chief' | 'secondary' | 'pending';
  isMe: boolean;
  invitationId: string | null;
}

/** Schéma `ReceivedInvitation` du contrat. */
export interface ReceivedInvitationDto {
  id: string;
  invitedAt: string;
  pet: { id: string; name: string; photoUrl: string | null; photoSample: string | null };
  invitedBy: { name: string; email: string };
}

const fullName = (u: DirectoryUser) => `${u.firstName} ${u.lastName}`.trim();
const sameEmail = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Partage d'un chien : propriétaires (chef, seconds), invitations (Q3 : acceptation explicite). */
@Injectable()
export class SharingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pets: Pets,
    private readonly directory: UserDirectory,
    private readonly photos: PhotoStorage,
    private readonly clock: Clock,
  ) {}

  /** Chef d'abord, puis seconds, puis invitations en attente (RG15). */
  async owners(userId: string, petId: string): Promise<PetOwnerDto[]> {
    await this.pets.getForUser(petId, userId);
    const [owners, pending] = await Promise.all([
      this.prisma.petOwner.findMany({ where: { petId } }),
      this.prisma.invitation.findMany({ where: { petId, status: 'pending' }, orderBy: { invitedAt: 'asc' } }),
    ]);
    const users = await this.directory.lookup({ ids: owners.map((o) => o.userId) });
    const byId = new Map(users.map((u) => [u.id, u]));
    const members: PetOwnerDto[] = owners
      .map((o) => {
        const user = byId.get(o.userId);
        return {
          userId: o.userId,
          name: user ? fullName(user) : null,
          email: user?.email ?? '',
          role: o.role === 'chief' ? ('chief' as const) : ('secondary' as const),
          isMe: o.userId === userId,
          invitationId: null,
        };
      })
      .sort(
        (a, b) =>
          Number(b.role === 'chief') - Number(a.role === 'chief') ||
          (a.name ?? '').localeCompare(b.name ?? '', 'fr'),
      );
    return [
      ...members,
      ...pending.map((i) => ({
        userId: null,
        name: null,
        email: i.invitedEmail,
        role: 'pending' as const,
        isMe: false,
        invitationId: i.id,
      })),
    ];
  }

  /** Seul le chef invite (S18). Une invitation en attente par chien et par e-mail (RG76). */
  async invite(userId: string, petId: string, rawEmail: string): Promise<PetOwnerDto> {
    const email = rawEmail.trim();
    await this.requireChief(userId, petId);
    const owners = await this.owners(userId, petId);
    if (owners.some((o) => o.role !== 'pending' && sameEmail(o.email, email))) throw Errors.alreadyOwner();
    if (owners.some((o) => o.role === 'pending' && sameEmail(o.email, email)))
      throw Errors.invitationAlreadyPending();
    try {
      const invitation = await this.prisma.invitation.create({
        data: { petId, userId, invitedEmail: email },
      });
      return { userId: null, name: null, email, role: 'pending', isMe: false, invitationId: invitation.id };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw Errors.invitationAlreadyPending();
      }
      throw e;
    }
  }

  /** Le chef donne son rôle à un second ; les deux rôles changent dans la même transaction (RG73). */
  async transferChief(userId: string, petId: string, targetId: string): Promise<PetOwnerDto[]> {
    await this.requireChief(userId, petId);
    const target = UUID.test(targetId)
      ? await this.prisma.petOwner.findUnique({
          where: { userId_petId: { userId: targetId.toLowerCase(), petId } },
        })
      : null;
    if (!target || target.role !== 'secondary') throw Errors.ownerNotFound();
    await this.prisma.$transaction([
      // Ordre imposé par l'index unique partiel « un seul chef » : l'ancien chef cède d'abord.
      this.prisma.petOwner.update({
        where: { userId_petId: { userId, petId } },
        data: { role: 'secondary' },
      }),
      this.prisma.petOwner.update({
        where: { userId_petId: { userId: target.userId, petId } },
        data: { role: 'chief' },
      }),
    ]);
    return this.owners(userId, petId);
  }

  /** Invitations en attente adressées à l'e-mail de mon compte, sans casse (RG10). */
  async received(userId: string): Promise<ReceivedInvitationDto[]> {
    const email = await this.myEmail(userId);
    const invitations = await this.prisma.invitation.findMany({
      where: { status: 'pending', invitedEmail: { equals: email, mode: 'insensitive' } },
      include: { pet: { select: { id: true, name: true, photo: true } } },
      orderBy: { invitedAt: 'desc' },
    });
    const senders = await this.directory.lookup({ ids: [...new Set(invitations.map((i) => i.userId))] });
    const byId = new Map(senders.map((u) => [u.id, u]));
    return invitations.map((i) => {
      const sender = byId.get(i.userId);
      return {
        id: i.id,
        invitedAt: isoSeconds(i.invitedAt),
        pet: {
          id: i.pet.id,
          name: i.pet.name,
          photoUrl: this.photos.isStoredFile(i.pet.photo) ? this.photos.url(i.pet.photo) : null,
          photoSample: isSamplePhoto(i.pet.photo) ? i.pet.photo : null,
        },
        invitedBy: { name: sender ? fullName(sender) : '', email: sender?.email ?? '' },
      };
    });
  }

  /** Je deviens second du chien (RG75) ; il apparaît dans `GET /pets`. */
  async accept(userId: string, invitationId: string): Promise<PetDto> {
    const invitation = await this.receivedInvitation(userId, invitationId);
    await this.prisma.$transaction([
      this.prisma.petOwner.upsert({
        where: { userId_petId: { userId, petId: invitation.petId } },
        create: { userId, petId: invitation.petId, role: 'secondary' },
        update: {},
      }),
      this.prisma.invitation.update({
        where: { id: invitation.id },
        data: { status: 'accepted', respondedAt: this.clock.now() },
      }),
    ]);
    return this.pets.toDto(await this.pets.getForUser(invitation.petId, userId));
  }

  async decline(userId: string, invitationId: string): Promise<void> {
    const invitation = await this.receivedInvitation(userId, invitationId);
    await this.prisma.invitation.update({
      where: { id: invitation.id },
      data: { status: 'declined', respondedAt: this.clock.now() },
    });
  }

  private async receivedInvitation(userId: string, invitationId: string) {
    if (!UUID.test(invitationId)) throw Errors.invitationNotFound();
    const email = await this.myEmail(userId);
    const invitation = await this.prisma.invitation.findFirst({
      where: { id: invitationId, status: 'pending', invitedEmail: { equals: email, mode: 'insensitive' } },
    });
    if (!invitation) throw Errors.invitationNotFound();
    return invitation;
  }

  private async requireChief(userId: string, petId: string): Promise<void> {
    const pet = await this.pets.getForUser(petId, userId);
    if (pet.owners[0]?.role !== 'chief') throw Errors.notChief();
  }

  private async myEmail(userId: string): Promise<string> {
    const [me] = await this.directory.lookup({ ids: [userId] });
    if (!me) throw Errors.invitationNotFound();
    return me.email;
  }
}
